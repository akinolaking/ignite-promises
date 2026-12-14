import { toQR } from '../../modules/live/index.mjs';
export { toQR };

// Four clear modules on every side keep projectors and phone cameras reliable.
export function inviteQR(link, width = 184) {
  const cells = toQR(link, 0);
  const size = Math.sqrt(cells.length);
  let path = '';
  for (let i=0; i<cells.length; i++) {
    if (cells[i]) path += 'M'+(4+i%size)+' '+(4+Math.floor(i/size))+'h1v1h-1z';
  }
  return '<svg role="img" aria-label="Scan to join this worship session" width="'+width+
    '" style="display:block;max-width:100%;height:auto;margin:16px auto" viewBox="0 0 '+(size+8)+' '+(size+8)+
    '" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path fill="#101D40" d="'+path+'"/></svg>';
}
