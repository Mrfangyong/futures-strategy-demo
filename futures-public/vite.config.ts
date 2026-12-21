import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import {fileURLToPath} from 'node:url';
import {relative,resolve} from 'node:path';

const root=fileURLToPath(new URL('..',import.meta.url));
const allowed=new Set([
  'futures-public/main.tsx','futures-public/base.css','futures-public/index.html',
  'app/futures-demo.tsx','app/futures-candles.tsx','app/futures-research.tsx','app/futures-live.tsx','app/futures-multiframe.tsx','app/futures-demo.css',
  'lib/futures-demo.ts','lib/futures-chart.ts','lib/futures-research.ts','lib/futures-multiframe.ts','lib/futures-execution.ts',
  'app/futures-data.tsx','app/futures-backtest-settings.tsx','app/futures-replay.tsx','lib/futures-data.ts','lib/futures-matching.ts','lib/futures-replay.ts',
  'samples/futures/gold-akshare-daily.json','samples/futures/gold-akshare-minutes.json',
]);
export default defineConfig({
  root:resolve(root,'futures-public'),
  base:'./',
  publicDir:false,
  plugins:[react(),{
    name:'futures-only-publication',
    generateBundle(){
      for(const id of this.getModuleIds()){
        if(id.startsWith('\0')||!id.startsWith('/'))continue;
        const path=relative(root,id.split('?')[0]);
        if(path.includes('node_modules/'))continue;
        if(!allowed.has(path))throw new Error(`非期货 Demo 模块禁止发布：${path}`);
      }
    },
  }],
  build:{outDir:resolve(root,'docs'),emptyOutDir:true},
});
