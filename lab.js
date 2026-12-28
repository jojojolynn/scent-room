let labRoom,py,mode,fs9
const elm=id=>document.getElementById(id)
async function rotateRoom(){
 if(labRoom)labRoom.close()
 elm('feedback').textContent='';elm('linkstatus').textContent='等待平板扫码'
 elm('joinlink').hidden=false;labRoom=await createLabRoom()
}
const launched=rotateRoom()
elm('renew').onclick=()=>{if(!labRoom.connected||confirm('当前平板将断开，需重新扫码。继续吗？'))rotateRoom()}
elm('stopRoom').onclick=()=>{if(!confirm('断开后需重新生成二维码并扫码连接。继续吗？'))return;elm('joinlink').hidden=true;labRoom.close();elm('qr').getContext('2d').clearRect(0,0,248,248);elm('joinlink').removeAttribute('href')}
async function confirmFrame(title){
 if(!labRoom.connected){elm('feedback').textContent='请先让平板扫码连接';return}
 const n=await labRoom.show(title)
 elm('feedback').textContent='等待平板确认…'
 for(let j=0;j<65;j++){await new Promise(r=>setTimeout(r,100));if(labRoom.ack===n){elm('feedback').textContent='平板已显示「'+title+'」';return}}
 elm('feedback').textContent='未收到显示确认，请检查网络'
}
elm('previewTest').onclick=()=>confirmFrame('屏幕已连接')

const script9=u=>new Promise((ok,no)=>{let el=document.createElement('script');el.src=u;el.onload=ok;el.onerror=no;document.head.append(el)})
const sync9=read=>new Promise((ok,no)=>fs9.syncfs(read,e=>e?no(e):ok()))
function bytes9(expr){let b=py.runPython(expr);try{return b.toJs().slice()}finally{b.destroy()}}
async function labAPI(url,arg){
 if(url==='/api/info')return {connectedDisplays:+labRoom.connected}
 if(url==='/received')return labRoom.connected&&labRoom.ack===arg.id?Date.now():null
 if(url==='/screen'){
 let images=[]
 if(arg.key){
 if(!labRoom.connected)throw Error('请重新连接平板')
 py.globals.set('payload',JSON.stringify(arg))
 const result=py.runPython("args=json.loads(payload); frames=shown(args['pid'],args['key'],args.get('pair'));len(frames)")
 for(let i=0;i<result;i++)images.push(bytes9('frames['+i+']'))
 }
 return labRoom.show(arg.text||'请稍候',images,!!arg.key&&!images.length)
 }
 py.globals.set('path9',url);py.globals.set('input9',JSON.stringify(arg));py.globals.set('practice9',mode==='practice')
 const data=JSON.parse(py.runPython('json.dumps(route(path9,input9,practice9))'))
 if(['/save','/generate'].includes(url))await sync9(false)
 return data
}
const photoMap=new Map()
function photo9(k){
 if(!photoMap.has(k)){
 py.globals.set('photoKey',k.split('/')[1])
 const buf=bytes9(k.startsWith('base')?'images[photoKey]':'(store/photoKey).read_bytes()')
 photoMap.set(k,URL.createObjectURL(new Blob([buf],{type:'image/png'})))
 }
 return photoMap.get(k)
}
const watch9=new MutationObserver(()=>{
 for(let el of document.querySelectorAll('[data-photo]:not([src])'))el.src=photo9(el.dataset.photo)
 for(let el of document.querySelectorAll('[data-link]:not([href])'))el.href=photo9(el.dataset.link)
})
function downloadZip(){
 py.globals.set('exportPid',pid)
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([bytes9('export(exportPid)')],{type:'application/zip'}));a.download=mode+'-'+pid+'.zip';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
document.addEventListener('click',async e=>{if(e.target.closest('a[href^="/export/"]')){e.preventDefault();e.stopPropagation();await save();downloadZip()}},true)
elm('file').onchange=async e=>{
 const f=e.target.files[0];if(!f)return
 const tell=m=>elm('loading').textContent=m
 try{
 tell('正在核对材料包…')
 const buf=new Uint8Array(await f.arrayBuffer())
 if(Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buf)),x=>x.toString(16).padStart(2,'0')).join('')!=='cd5986678ff7133f1e0b0d1587d6086ce1f6a22ec6bb95a87adddaaf9cd7f521')throw Error('请选择配套的九气味现场材料.zip')
 mode=elm('runmode').value;elm('file').disabled=true
 tell('正在启动实验程序，首次加载约 13 MB…')
 await launched;await script9('pyodide.js');py=await loadPyodide({indexURL:new URL('./',location.href).href})
 fs9=py.FS;fs9.mkdir('data');fs9.writeFile('data/九气味现场材料.zip',buf)
 const dir=fs9.cwd()+'/'+mode;fs9.mkdir(dir);fs9.mount(fs9.filesystems.IDBFS,{},dir);await sync9(true)
 for(const name of ['allocate9','protocol']){
 const content=await (await fetch(name+'.py')).text()
 if(name==='allocate9')fs9.writeFile('allocate9.py',content);else py.runPython(content.replace('store=Path("records")','store=Path("'+mode+'")'))
 }
 watch9.observe(elm('app'),{childList:true,subtree:true})
 await script9('admin.js?v=3');elm('boot').hidden=true
 }catch(err){tell('加载失败。'+String(err).slice(-240));console.error(err);e.target.value=''}
}
