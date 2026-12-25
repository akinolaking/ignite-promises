export function pageRange(total:number,page:number,size:number) {
 const limit=[10,25,50].includes(size)?size:10
 const pages=Math.max(1,Math.ceil(total/limit))
 const current=Math.max(0,Math.min(pages-1,Number.isInteger(page)?page:0))
 return {current,pages,start:current*limit,end:Math.min((current+1)*limit,total)}
}
export function csv(rows:(string|number)[][]) {
 return rows.map(row=>row.map(value=>{
  const s=String(value).replace(/[\r\n\t]+/g,' ')
  // Formula characters are interpreted even inside quoted spreadsheet cells.
  return '"'+(/^\s*[=+@-]/.test(s)?"'":'')+s.replaceAll('"','""')+'"'
 }).join(',')).join('\r\n')+'\r\n'
}
export function downloadReport(name:string,rows:(string|number)[][]) {
 const url=URL.createObjectURL(new Blob([csv(rows)],{type:'text/csv;charset=utf-8'}))
 const a=document.createElement('a')
 a.download='promises-'+name+'-'+new Date().toISOString().slice(0,10)+'.csv'
 a.href=url
 a.click()
 setTimeout(()=>URL.revokeObjectURL(url),1000)
}
export function dateMatches(at:string,from:string,to:string) {
 const n=Date.parse(at)
 if(!Number.isFinite(n))return !from&&!to
 const day=new Date(n).toISOString().slice(0,10)
 return (!from||day>=from)&&(!to||day<=to)
}
export function statusMatches(status:number,filter:string) {
 return !filter||String(Math.floor(status/100))===filter
}
