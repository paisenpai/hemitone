import {spawn} from 'node:child_process'
import {lookup} from 'node:dns/promises'
import {BlockList,isIP} from 'node:net'
import {mkdtemp,rm,lstat,readdir,realpath} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

export const playlistLimit=50
const byteLimit=512*1024**2
const blocked=new BlockList()
for(const [ip,prefix] of [
  ['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],
  ['172.16.0.0',12],['192.0.0.0',24],['192.168.0.0',16],['198.18.0.0',15],['224.0.0.0',3]
]) blocked.addSubnet(ip,prefix)

function error(code,message) {
  return Object.assign(Error(message),{code,...(code==='INVALID_URL'?{usage:true}:{})})
}
function publicAddress(ip) {
  if(isIP(ip)===4) return !blocked.check(ip)
  // Only public IPv6 unicast. Exclude 6to4 and Teredo tunnels.
  return isIP(ip)===6 && /^[23]/.test(ip) && !/^(2002:|2001:0?:)/i.test(ip)
}
const invalidUrl=()=>error('INVALID_URL','Enter a public HTTP or HTTPS URL without credentials.')
export function validateMediaUrl(value) {
  if(typeof value!=='string' || value.length>8192 || !/^https?:\/\/[^/]/i.test(value) ||
    /[\s\x00-\x1f\x7f\\]/.test(value)) throw invalidUrl()
  let url
  try {url=new URL(value)} catch {throw invalidUrl()}
  const host=url.hostname.replace(/^\[|\]$|\.$/g,'')
  if(url.username || url.password || !host || (isIP(host)?!publicAddress(host):
    !host.includes('.') || /(^|\.)(localhost|local|internal|home|lan)$/i.test(host))) throw invalidUrl()
  return url.href
}

// This is an initial destination check. yt-dlp handles subsequent redirects
// and requests for media, so the user must still trust the provider.
async function destination(value,signal) {
  signal?.throwIfAborted()
  const url=validateMediaUrl(value)
  const host=new URL(url).hostname.replace(/^\[|\]$/g,'')
  if(!isIP(host)) {
    const timeout=AbortSignal.timeout(15000)
    const guard=signal?AbortSignal.any([signal,timeout]):timeout
    let cancel
    const waiting=new Promise((_,reject)=>{
      cancel=()=>reject(guard.reason)
      guard.addEventListener('abort',cancel,{once:true})
    })
    let addresses
    try {addresses=await Promise.race([lookup(host,{all:true}),waiting])}
    catch {
      signal?.throwIfAborted()
      throw error('DNS','Could not resolve the media host.')
    } finally {guard.removeEventListener('abort',cancel)}
    if(!addresses.length || addresses.some(({address})=>!publicAddress(address))) throw invalidUrl()
  }
  return url
}

function clean(s) {
  return typeof s==='string'?s.replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,256):''
}
function metadata(data,index) {
  const {duration}=data
  return {index,title:clean(data.title)||'Audio '+index,
    duration:Number.isFinite(duration)&&duration>=0?duration:null,
    artist:clean(data.artist)||undefined,album:clean(data.album)||undefined}
}
function diagnostic(text) {
  // Never copy the raw tool diagnostic, signed links or remote text to clients.
  if(/no such option|unrecognized arguments/i.test(text)) return error('YTDLP_VERSION','Update yt-dlp to a current version.')
  if(/unsupported url/i.test(text)) return error('UNSUPPORTED','yt-dlp does not support this link.')
  if(/sign in|log in|login|cookies|private video|401|403/i.test(text)) return error('RESTRICTED','The provider requires access. Choose public media.')
  if(/timed out|connection|resolve/i.test(text)) return error('NETWORK','Could not reach the media provider. Try again.')
  if(/ffmpeg/i.test(text)) return error('FFMPEG','Check that FFmpeg is installed and available on PATH.')
  return error('YTDLP','yt-dlp could not read this media. Check the link or update yt-dlp.')
}
const sizeError=()=>error('SIZE','Choose a file up to 512 MiB.')
const empty=()=>error('NO_MEDIA','No downloadable audio found. Live streams are unsupported.')

// Each process has its own empty directory, no inherited tool configuration
// and no user-controlled options. Request only the fields the client needs.
function invoke(url,{directory,signal,playlist=false,index,quality,artwork,onProgress}) {
  const preview=!quality
  const args=['--ignore-config','--no-plugin-dirs','--no-cache-dir','--no-remote-components',
    '--no-update','--encoding','utf-8','--no-color','--socket-timeout','15',
    '--retries','2','--fragment-retries','2','--abort-on-unavailable-fragments',
    '--match-filters','!is_live','--max-filesize',String(byteLimit),
    playlist?'--yes-playlist':'--no-playlist','--playlist-items',preview&&playlist?'1:'+playlistLimit:String(index??1),
    '--print','%(.{title,playlist_title,playlist_index,duration,artist,album})j']
  if(preview) args.push('--simulate','--flat-playlist')
  else {
    args.push('--no-simulate','--no-overwrites','--restrict-filenames','-o','media.%(ext)s',
      '-f',quality==='smallest'?'wa/w':'ba/b','--newline','--progress','--progress-delta','0.25',
      '--progress-template','download:PROGRESS %(progress._percent_str)s')
    if(artwork) args.push('--write-thumbnail','-o','thumbnail:cover.%(ext)s','--convert-thumbnails','jpg')
  }
  const env={}
  for(const [key,val] of Object.entries(process.env))
    if(/^(path|pathext|systemroot|windir|tmp|temp|tmpdir|lang|lc_all|localappdata|userprofile|home)$/i.test(key)) env[key]=val
  return new Promise((resolve,reject)=>{
    signal?.throwIfAborted()
    const windows=process.platform==='win32'
    const child=spawn('yt-dlp',[...args,'--',url],{cwd:directory,windowsHide:true,detached:!windows,
      stdio:['ignore','pipe','pipe'],env})
    let failure,buffer='',diagnostics='',total=0,title='',checking=false
    const items=[]
    function stop(reason) {
      if(failure) return
      failure=reason
      if(!child.pid || child.exitCode!==null) return
      if(windows) {
        // The Windows single-file yt-dlp distribution launches a child.
        const kill=spawn(join(process.env.SystemRoot,'System32','taskkill.exe'),['/PID',String(child.pid),'/T','/F'],
          {windowsHide:true,stdio:'ignore'})
        kill.on('error',()=>child.kill('SIGKILL'))
        kill.on('close',code=>{if(code) child.kill('SIGKILL')})
      } else {
        try {process.kill(-child.pid,'SIGKILL')} catch {child.kill('SIGKILL')}
      }
    }
    const abort=()=>stop(signal.reason)
    signal?.addEventListener('abort',abort,{once:true})
    const timeout=setTimeout(()=>stop(error('TIMEOUT','yt-dlp timed out. Try a shorter file.')),preview?90000:1200000)
    // --max-filesize is advisory for sources with unknown size and fragments.
    const check=preview?null:setInterval(async()=>{
      if(checking || failure) return
      checking=true
      try {
        let bytes=0
        for(const file of await readdir(directory)) {
          const entry=await lstat(join(directory,file)).catch(()=>null)
          bytes+=entry?.size||0
          if(bytes>byteLimit) {stop(sizeError());break}
        }
      } catch {stop(error('TEMP','Download folder is unavailable.'))}
      finally {checking=false}
    },500)
    function parse(line) {
      const progress=/^PROGRESS\s+(\d+(?:\.\d+)?)%/.exec(line)
      if(progress) return onProgress?.(Math.min(99,Number(progress[1])))
      if(!line.startsWith('{')) return
      const data=JSON.parse(line)
      const number=data.playlist_index??items.length+1
      if(!Number.isInteger(number) || number<1 || number>playlistLimit ||
        (index!=null && number!==index) || items.length>=(preview&&playlist?playlistLimit:1))
        throw error('PLAYLIST','Playlist changed. Preview the link again.')
      title||=clean(data.playlist_title)
      items.push(metadata(data,number))
    }
    child.on('error',e=>{failure??=e.code==='ENOENT'?error('YTDLP_MISSING','Install yt-dlp and put it on PATH.'):error('YTDLP','Could not start yt-dlp.')})
    child.stderr.setEncoding('utf8').on('data',s=>{diagnostics=(diagnostics+s).slice(-4096)})
    child.stdout.setEncoding('utf8').on('data',s=>{
      if(failure) return
      total+=s.length
      if(total>1024**2) return stop(error('METADATA','Media response too large.'))
      const lines=(buffer+s).split(/\r?\n/)
      buffer=lines.pop()
      try {for(const line of lines) if(!failure) parse(line)}
      catch(e) {stop(e instanceof SyntaxError?error('METADATA','Invalid media response.'):e)}
    })
    child.on('close',code=>{
      clearTimeout(timeout)
      clearInterval(check)
      signal?.removeEventListener('abort',abort)
      if(failure) return reject(failure)
      if(code!==0) return reject(diagnostic(diagnostics))
      if(!items.length) return reject(empty())
      resolve({title:title||items[0].title,items})
    })
  })
}

export async function inspectMedia(value,{signal,playlist=false}={}) {
  const url=await destination(value,signal)
  const directory=await mkdtemp(join(tmpdir(),'hemitone-preview-'))
  try {return await invoke(url,{directory,signal,playlist})}
  finally {await rm(directory,{recursive:true,force:true,maxRetries:3})}
}

export async function fetchMedia(value,{directory,signal,index=null,quality='best',artwork=false,onProgress}={}) {
  if(index!==null && (!Number.isInteger(index) || index<1 || index>playlistLimit)) throw error('PLAYLIST','Invalid playlist item.')
  if(!['best','smallest'].includes(quality)) throw error('QUALITY','Choose best or smallest.')
  if(!(await lstat(directory)).isDirectory() || (await readdir(directory)).length)
    throw error('TEMP','Use a new, empty download folder.')
  directory=await realpath(directory)
  const url=await destination(value,signal)
  const {items}=await invoke(url,{directory,signal,playlist:index!==null,index,quality,artwork,onProgress})
  signal?.throwIfAborted()
  const files=await readdir(directory)
  const filename=files.find(f=>/^media\.[a-z0-9]{1,10}$/i.test(f) && !/\.(part|ytdl)$/i.test(f))
  if(!filename) throw empty()
  const path=join(directory,filename),stat=await lstat(path)
  if(!stat.isFile() || !stat.size || stat.nlink!==1) throw empty()
  if(stat.size>byteLimit) throw sizeError()
  const {title,artist,album}=items[0]
  const result={path,title,artist,album}
  if(artwork && files.includes('cover.jpg')) {
    const cover=join(directory,'cover.jpg'),info=await lstat(cover)
    if(info.isFile() && info.nlink===1 && info.size && info.size<=5*1024**2) result.cover=cover
  }
  onProgress?.(100)
  return result
}
