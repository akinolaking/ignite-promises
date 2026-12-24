export type RequestLive = <T>(path:string, method?:'GET'|'POST'|'DELETE'|'PATCH', body?:unknown, signal?:AbortSignal)=>Promise<T>;
export type Command = <T>(action:string, fields?:Record<string,unknown>, signal?:AbortSignal)=>Promise<T>;
export type Recent = {
  code:string;title:string;restricted?:boolean;startsAt?:string;expiresAt:string;
  endedAt?:string;released?:number;played?:number;
};
export type Room = Recent & {
  hostLabel?:string; scheduled?:boolean; ended?:boolean; moodId?:string|null; caption?:string;
  locked?:boolean; passUntil?:string; guestLimit?:number|null; relayActive?:boolean;
  relayAvailable?:boolean; total:number; counts:Record<string,number>;
  admitted?:boolean; pendingApproval?:boolean; visitor?:string; needsPass?:boolean; waiting?:boolean;
};
export type Role = {
  guests?:string[];listeners?:string[];pending?:string[];accepted?:boolean;mayEnd?:boolean;
  mayCue?:boolean;waiting?:number;locked?:boolean;onAir?:boolean;
  quality?:{present:number;started:number;withinFive:number;stalls:number;stalled:number;loss:number;reconnects:number;waitingAudio:number};
};
export const formatTime=(date:string)=>new Date(date).toLocaleString(undefined,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
export const newKey=()=>crypto.randomUUID();
export const newPass=()=>newKey().replaceAll('-','').slice(0,12);
export const validCode=(code:string)=>/^[A-Z0-9]{6}$/.test(code);
export const message=(error:unknown)=>{
  const status=(error as {status?:number})?.status;
  switch(status){
    case 400: return 'Check the details and try again.';
    case 401: return 'Sign in again to continue.';
    case 403: return 'You no longer have access to this action. Check your role and plan.';
    case 404: return 'We couldn’t find that gathering. Check the code.';
    case 409: return 'The gathering has changed. Refresh before trying again.';
    case 410: return 'This gathering or invitation has ended.';
    case 429: return 'Please wait a moment before trying again.';
    default: return 'We couldn’t connect. Check your connection and try again.';
  }
};
