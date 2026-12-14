import { installForTesting } from './shared/request.mjs';
// Codes identify rooms. The server issues a separate capability on admission.
// Never transfer an incoming URL, token or host-supplied title to the app.
export function destination(location,value){
  const code=/^[a-z0-9]{6}$/i.test(value) ? value.toUpperCase() : null;
  if(!code)return null;
  const live=location.origin==='https://live.mypromises.xyz';
  return {
    browser:(live?'https://app.mypromises.xyz':'')+'/Promises.html#live='+code,
    app:'ignitepromises://live/'+code
  };
}
export function mountInvite(doc,location) {
  const form=doc.querySelector('form'),input=doc.querySelector('#code');
  const launch=doc.querySelector('#app'),message=doc.querySelector('#message');
  const match=/^\/j\/([a-z0-9]{6})$/i.exec(location.pathname);
  if(location.origin==='https://live.mypromises.xyz')doc.querySelector('#home').href='https://mypromises.xyz/';
  if(match)input.value=match[1].toUpperCase();
  function update(){
    const urls=destination(location,input.value);
    launch.hidden=!urls;
    if(urls)launch.href=urls.app;
    else launch.removeAttribute('href');
    message.textContent=input.value&&!urls?'Enter six letters or numbers.':'';
    return urls;
  }
  input.addEventListener('input',update);
  form.addEventListener('submit',event=>{
    event.preventDefault();
    const urls=update();
    if(urls)location.assign(urls.browser);
  });
  form.hidden=false;
  update();
  installForTesting(doc.querySelector('#install'),location.origin);
}
if(typeof document!=='undefined')mountInvite(document,window.location);
