// Compile against the header emitted by the pinned Blood compiler.
#include "hemitone.h"

int main(void) {
    enum { frames = 4096 };
    float samples[frames] = { 1, -1 };
    float peaks[1] = { 0 }, state[4] = { 0 };
    int16_t pcm[frames];
    uint32_t header[11];
    uint8_t flac[65536];

    if (!hemitone_effect(samples, frames, 0, frames, 0, 0.5f)) return 1;
    if (!hemitone_filter(samples, frames, state, 4, 5, 0, 0)) return 2;
    if (!hemitone_peaks(samples, frames, peaks, 1, 0, frames) || peaks[0] != 0.5f) return 3;
    if (!hemitone_pcm(samples, frames, pcm, frames, 1, 0)) return 4;
    if (pcm[0] != -16384 || pcm[1] != 16384) return 5;
    if (!hemitone_header(header, 11, 44100, 1, sizeof pcm) || header[10] != sizeof pcm) return 6;
    uint32_t size = hemitone_flac((const uint8_t *)pcm, sizeof pcm, flac, sizeof flac, 44100, 1);
    if (size < 4 || flac[0] != 'f' || flac[1] != 'L' || flac[2] != 'a' || flac[3] != 'C') return 7;
    return 0;
}
