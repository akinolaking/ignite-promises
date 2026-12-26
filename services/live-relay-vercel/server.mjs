import {createServer} from 'node:http';
import {spawnSync} from 'node:child_process';
import {deployedConfig} from './protocol.mjs';
import {connectCoordinator} from './coordinator.mjs';
import {createAdapter} from './adapter.mjs';
const port=Number(process.env.PORT||8080);
let config=deployedConfig(process.env),bus,server;
try{if(!config||spawnSync('ffmpeg',['-version'],{stdio:'ignore'}).status!==0)throw Error();
  bus=await connectCoordinator({url:config.redisURL,...config});server=createAdapter({...config,bus});
}catch{bus?.close();server=createServer((req,res)=>{res.writeHead(req.url==='/healthz'?503:404,{'Cache-Control':'no-store'});res.end();});}
server.listen(port,'0.0.0.0');
process.on('SIGTERM',async()=>{if(server.shutdown)await server.shutdown();server.close();bus?.close();});
