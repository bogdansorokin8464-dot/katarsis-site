import { routeVtt, VttRoom } from './vtt-cloud.mjs';
export { VttRoom };
const VERSION={id:'2026.12.01.1',date:'1 декабря 2026',title:'Мудрость и Проклятие'};
const ROUTES=new Map([
 ['/', '/index.html'],['/play','/play/index.html'],['/play/','/play/index.html'],['/play/index.html','/play/index.html'],
 ['/privacy','/privacy.html'],['/terms','/terms.html'],['/gm','/gm.html'],['/gm/','/gm.html'],['/updates','/updates.html'],
 ['/rulebook','/rulebook/index.html'],['/rulebook/','/rulebook/index.html'],['/rulebook/index.html','/rulebook/index.html'],
 ['/rulebook.css','/rulebook.css'],['/rulebook.js','/rulebook.js'],
 ['/gm/tools','/build/materials/core.html'],
 ['/gm/screen','/gm-screen/index.html'],['/gm/screen/','/gm-screen/index.html'],
 ['/gm/soul-catharsis','/soul-catharsis/index.html'],['/gm/soul-catharsis/','/soul-catharsis/index.html'],
 ['/soul-catharsis.css','/soul-catharsis.css'],['/soul-catharsis.js','/soul-catharsis.js'],
 ['/gm/screen/a5','/gm-screen/a5.html'],['/gm/screen/a5/','/gm-screen/a5.html'],
 ['/gm/screen/a4','/gm-screen/a4.html'],['/gm/screen/a4/','/gm-screen/a4.html'],
 ['/gm/screen/a5.pdf','/gm-screen/a5.pdf'],['/gm/screen/a4.pdf','/gm-screen/a4.pdf'],['/gm/screen/all.pdf','/gm-screen/all.pdf'],
 ['/gm-screen.css','/gm-screen.css'],['/gm-screen.js','/gm-screen.js'],
 ['/memo','/memo.html'],['/memo/','/memo.html'],
 ['/vtt','/vtt/index.html'],['/vtt/','/vtt/index.html'],['/vtt/index.html','/vtt/index.html'],['/game','/vtt/index.html'],['/game/','/vtt/index.html'],['/vtt.js','/vtt.js'],['/vtt.css','/vtt.css'],
 ['/blank-sheet','/blank-sheet/index.html'],['/blank-sheet/','/blank-sheet/index.html'],['/blank-sheet.js','/blank-sheet.js'],['/sheet-enhancements.js','/sheet-enhancements.js'],['/sheet-enhancements.css','/sheet-enhancements.css'],
 ['/cinematic.css','/cinematic.css'],['/cinematic.js','/cinematic.js'],['/home.css','/home.css'],['/site.css','/site.css'],['/site.js','/site.js'],['/online.css','/online.css'],['/online.js','/online.js'],['/companion.js','/companion.js'],['/companion.css','/companion.css'],['/brand-font.css','/brand-font.css'],['/master-nav.js','/master-nav.js'],['/private-session.js','/master-nav.js'],['/robots.txt','/robots.txt']
]);
function headers(response,{asset=false,vtt=false}={}){
 const h=new Headers(response.headers);
 h.set('X-Content-Type-Options','nosniff');h.set('Referrer-Policy','same-origin');h.set('Permissions-Policy','camera=(), microphone=(), geolocation=()');h.set('X-Frame-Options','SAMEORIGIN');
 const csp="default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' data: blob:"+(vtt?' ws: wss:':'')+"; frame-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'";
 h.set('Content-Security-Policy',csp);
 h.set('Cache-Control',asset?'public, max-age=31536000, immutable':'no-cache');
 return new Response(response.body,{status:response.status,headers:h});
}
export default {async fetch(request,env){
 const url=new URL(request.url),path=url.pathname;
 if(path.startsWith('/vtt/api/')||path==='/vtt/ws') return routeVtt(request,env);
 if(!['GET','HEAD'].includes(request.method))return headers(new Response('Метод не поддерживается',{status:405,headers:{Allow:'GET, HEAD'}}));
 if(path==='/login')return new Response(null,{status:302,headers:{Location:'/gm','Cache-Control':'no-store'}});
 if(path==='/api/version')return headers(Response.json(VERSION));
 if(path==='/api/session')return headers(Response.json({openAccess:true,authenticationRequired:false}));
 const target=ROUTES.get(path)||(/^\/assets\/[a-f0-9]{24}\.(png|jpg|webp|svg|ttf|woff2?|pdf|bin)$/.test(path)?path:null);
 if(!target){
 const destination=new URL(request.url);destination.pathname='/404.html';destination.search='';
 const page=await env.ASSETS.fetch(new Request(destination,{method:request.method}));
 return headers(new Response(page.body,{status:404,headers:{'Content-Type':'text/html; charset=utf-8'}}));
 }
 const destination=new URL(request.url);destination.pathname=target;destination.search='';
 const clean=new Headers(request.headers);clean.delete('cookie');clean.delete('authorization');
 const result=await env.ASSETS.fetch(new Request(destination,{method:request.method,headers:clean}));
 const response=headers(result,{asset:target.startsWith('/assets/'),vtt:path==='/vtt'||path.startsWith('/vtt/')||path==='/game'||path==='/game/'||path==='/vtt.js'||path==='/vtt.css'});
 return response;
}};
