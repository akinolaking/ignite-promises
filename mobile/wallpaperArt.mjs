// Export the source landscape without the clock, controls or member data.
function landscape(dawn){
 const [night,sky,water,mist,hill,shore,trees,disk]=dawn?
 ['28345D','FFD0AA','FFBF9E','D3979D','A76280','6B527E','282643','FFF7DB']:
 ['0C1433','8497FF','BDBFFF','6973C6','384D99','23366D','0C1433','FFFDF6']
 const art='<circle cx="243" cy="311" r="117" fill="#FFF4E3" opacity=".055"/><circle cx="243" cy="311" r="90" fill="#FFF4E3" opacity=".09"/><circle cx="243" cy="311" r="70" fill="#FFF4E3" opacity=".1"/>'+
 '<circle cx="243" cy="311" r="47" fill="#'+disk+'"/>'+
 (dawn?'<path d="M72 251q9-2 16 4 4-10 16-12M88 223q6-1 10 4 4-8 12-9M119 237q6-1 9 3 3-7 9-7" fill="none" stroke="#493F65" stroke-width="2" stroke-linecap="round"/>':
 '<path fill="#FFF" d="M67 226l2 7 7 2-7 2-2 7-2-7-7-2 7-2zM161 287l3 9 9 3-9 3-3 9-3-9-9-3 9-3zM340 245l1 5 5 1-5 1-1 5-1-5-5-1 5-1zM264 224l57-28-55 30z"/><g fill="#FFF"><circle cx="79" cy="285" r="1"/><circle cx="121" cy="259" r="1.4"/><circle cx="220" cy="206" r="1"/><circle cx="324" cy="295" r="1.5"/><circle cx="23" cy="198" r="1"/><circle cx="155" cy="193" r="1.5"/></g>')+
 '<path fill="#'+mist+'" d="M0 293 52 316 69 316 110 331 150 335 182 349 213 356 240 364 268 358 311 334 330 332 368 304 402 289V366H0Z"/>'+
 '<path fill="#'+hill+'" d="M0 314 28 334 56 339 94 344 148 353 162 357 227 366 163 369 125 373 0 368ZM402 313 372 327 345 344 305 354 259 366 402 370Z"/>'+
 '<path d="M236 364H251L293 520H185Z" fill="#FFEFCA" opacity=".42"/>'+
 '<path d="M221 367h46m-29 7h11m-25 3h23m-34 7h28m-12 7h37m-33 5h11m-31 7h18m7 8h30m-49 8h32m-9 11h13m-29 10h25m-68-53h18m70-5h18m-32 16h24M140 396h26m51 59h28" stroke="#FFF8DA" stroke-width="2" stroke-linecap="round" fill="none"/>'+
 '<path fill="#'+shore+'" d="M0 339Q96 352 148 374L184 380H86Q147 395 174 411L104 413 187 455 0 453ZM402 326L363 348 316 363 277 375 350 374 306 390 352 389 269 422 353 421 402 414Z"/>'+
 '<path fill="#'+trees+'" d="M0 382L24 391 18 391 31 366 24 369 36 347 31 350 43 321 53 351 48 347 60 372 52 367 66 399 78 406 70 405 81 387 75 389 86 366 95 392 90 389 101 411C159 428 189 475 250 465L307 449 335 424 347 402 342 403 355 382 349 383 363 352 374 383 368 381 378 399 388 392 402 390V604H0Z"/>'

 const id=dawn?'dawn':'still';
 return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 402 874" width="402" height="874" preserveAspectRatio="xMidYMid slice">'+
  '<defs><linearGradient id="'+id+'Sky" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0" stop-color="#'+night+'"/><stop offset="1" stop-color="#'+sky+'"/></linearGradient>'+
  '<linearGradient id="'+id+'Lake" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0" stop-color="#'+water+'"/><stop offset="1" stop-color="#'+trees+'"/></linearGradient></defs>'+
  '<rect width="402" height="874" fill="#'+trees+'"/><rect width="402" height="85" fill="#'+night+'"/>'+
  '<g transform="translate(0 84)"><rect width="402" height="365" fill="url(#'+id+'Sky)"/>'+
  '<rect y="364" width="402" height="240" fill="url(#'+id+'Lake)"/>'+art+'</g></svg>';
}

export const stillWater=landscape(false);
export const firstLight=landscape(true);
