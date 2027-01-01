const {app,BrowserWindow,protocol,session,dialog,systemPreferences}=require('electron')
const {readFile}=require('node:fs/promises')
const path=require('node:path')
const origin='hemitone://editor'
const root=path.join(__dirname,'editor')
const types=require('./assets.json')
protocol.registerSchemesAsPrivileged([{scheme:'hemitone',privileges:{
  standard:true,secure:true,supportFetchAPI:true,corsEnabled:true
}}])

function openEditor() {
  const window=new BrowserWindow({
    width:1180,height:760,minWidth:640,minHeight:480,backgroundColor:'#131316',
    title:'Hemitone',icon:path.join(root,'icon-512.png'),autoHideMenuBar:true,
    webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}
  })
  window.webContents.setWindowOpenHandler(()=>({action:'deny'}))
  window.webContents.on('will-navigate',event=>event.preventDefault())
  window.loadURL(origin+'/index.html')
}
app.whenReady().then(()=>{
  protocol.handle('hemitone',async request=>{
    const url=new URL(request.url)
    const key=url.pathname.slice(1)
    if(url.host!=='editor' || !Object.hasOwn(types,key)) return new Response(null,{status:404})
    return new Response(await readFile(path.join(root,key)),{headers:{'Content-Type':types[key]}})
  })
  const user=session.defaultSession
  user.setPermissionCheckHandler((_,permission,url)=>permission==='media' && url.startsWith(origin+'/'))
  user.setPermissionRequestHandler(async (contents,permission,reply,details)=>{
    if(permission!=='media' || contents.getURL()!==origin+'/index.html' ||
      details.mediaTypes?.join(',')!=='audio') return reply(false)
    try {
      const {response}=await dialog.showMessageBox(BrowserWindow.fromWebContents(contents),{
        message:'Allow Hemitone to record from your microphone?',buttons:['Cancel','Record'],cancelId:0
      })
      reply(response===1 && (process.platform!=='darwin' || await systemPreferences.askForMediaAccess('microphone')))
    } catch {reply(false)}
  })
  openEditor()
  app.on('activate',()=>{if(!BrowserWindow.getAllWindows().length) openEditor()})
})
app.on('window-all-closed',()=>{if(process.platform!=='darwin') app.quit()})
