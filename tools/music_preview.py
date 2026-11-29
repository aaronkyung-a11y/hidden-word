import asyncio, base64, subprocess
from playwright.async_api import async_playwright
MUSIC_JS = open('/home/claude/app/src/music.js', encoding='utf-8').read()
JS = MUSIC_JS + r'''
;(async () => {
  const total = 52, sr = 44100;
  const ctx = new OfflineAudioContext(2, sr * total, sr);
  const tl = [[0,0,0],[8,1,0],[14,2,0],[24,2,0,'hit'],[25,3,0],[29,3,0.3],[33,3,0.7],[35,3,1],[37,-1,0,'reveal'],[40,-1,0,'ok'],[42,4,0]];
  MUSIC.renderTimeline(ctx, tl, total);
  const buf = await ctx.startRendering();
  const L = buf.getChannelData(0), R = buf.getChannelData(1), n = L.length;
  let peak = 0; for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
  const out = new DataView(new ArrayBuffer(44 + n * 4));
  const w = (o, s) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
  w(0,'RIFF'); out.setUint32(4, 36 + n * 4, true); w(8,'WAVE'); w(12,'fmt '); out.setUint32(16,16,true); out.setUint16(20,1,true); out.setUint16(22,2,true);
  out.setUint32(24,sr,true); out.setUint32(28,sr*4,true); out.setUint16(32,4,true); out.setUint16(34,16,true); w(36,'data'); out.setUint32(40,n*4,true);
  for (let i = 0; i < n; i++) { out.setInt16(44+i*4, Math.max(-1,Math.min(1,L[i]))*32767, true); out.setInt16(46+i*4, Math.max(-1,Math.min(1,R[i]))*32767, true); }
  const bytes = new Uint8Array(out.buffer); let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  window.__wav = btoa(s); window.__peak = peak;
})();
'''
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('about:blank'); await pg.evaluate(JS)
        await pg.wait_for_function('window.__wav', timeout=180000)
        data = await pg.evaluate('window.__wav'); peak = await pg.evaluate('window.__peak')
        open('/home/claude/tests/bgm_preview.wav', 'wb').write(base64.b64decode(data))
        print('peak', round(peak, 3), 'errors', errs)
        await b.close()
asyncio.run(main())
subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', '/home/claude/tests/bgm_preview.wav', '-af', 'loudnorm=I=-16:TP=-1.5', '-b:a', '160k', '/home/claude/tests/hidden-word-bgm-preview.mp3'], check=True)
print(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration,size', '-of', 'csv=p=0', '/home/claude/tests/hidden-word-bgm-preview.mp3'], capture_output=True, text=True).stdout)
