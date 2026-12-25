import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, symlink } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { neon, neonConfig } from '@neondatabase/serverless';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const { PGlite } = createRequire(new URL('../native/package.json', import.meta.url))('@electric-sql/pglite');
const git = (...args) => execFileSync('git', args, { cwd:repo, maxBuffer:64*1024*1024 });
const resolveCommit = ref => git('rev-parse','--verify','--end-of-options',ref+'^{commit}').toString().trim();
const [previousRef='HEAD^1', candidateRef='HEAD', ...extra] = process.argv.slice(2);
assert.equal(extra.length,0,'Pass a previous commit and a candidate commit.');
const previous = resolveCommit(previousRef);
const candidate = resolveCommit(candidateRef);
assert.notEqual(previous,candidate,'Choose two distinct releases.');
git('merge-base','--is-ancestor',previous,candidate);

const synthetic = 'user_rehearsal';
const alice = synthetic+'Alice', bob = synthetic+'Bob', admin = synthetic+'Admin';
const identities = new Map(['low','mfa'].flatMap(level =>
  [alice,bob,admin].map(id=>['Bearer '+level+'-'+id,id])));
const env = {
  VERCEL_ENV:'production',
  DATABASE_URL:'postgresql://promises_runtime@database.invalid/rehearsal',
  PROMISES_REQUIRE_TERMS:'true',
  PROMISES_SUPER_ADMINS:admin
};
const parsers = Object.fromEntries([16,20,23,25,114,1184,3802].map(id=>[id,value=>value]));
const schema = ['schema','live','production','journal','billing','live-audio','operations','partners','transport','privacy'];
const temporary = await mkdtemp(join(tmpdir(),'promises-recovery-'));
const databases = new Set();
const originalFetch = neonConfig.fetchFunction;
const originalEndpoint = neonConfig.fetchEndpoint;
let server;

async function archive(sha) {
  const dir = join(temporary,sha);
  await mkdir(dir);
  execFileSync('tar',['-x','-f','-','-C',dir],{input:git('archive','--format=tar',sha)});
  await symlink(join(repo,'node_modules'),join(dir,'node_modules'),'dir');
  const load = path => import(pathToFileURL(join(dir,path)));
  const [{createApp},{Problem},{scopedNeon},{productionSQL}] = await Promise.all([
    load('server/app.mjs'),load('server/shared/errors.mjs'),load('db/scoped-neon.mjs'),load('scripts/production-sql.mjs')
  ]);
  const build = (sql) => createApp({
    connect:ctx=>scopedNeon(sql,ctx,env),
    hasDatabase:()=>true,
    env,
    clerk:{
      billingEnabled:()=>false,
      verify:async ({authorization})=>{
        const userId = identities.get(authorization);
        if(!userId)throw new Problem(401,'Sign in again.');
        return {userId,user:{},factorAge:authorization.startsWith('Bearer mfa-')?1:null};
      }
    }
  });
  return {dir,build,productionSQL,scopedNeon};
}

async function database(options) {
  const db=await PGlite.create(options);
  databases.add(db);
  return db;
}

function day(offset=0) {
  const current=new Date();
  current.setUTCDate(current.getUTCDate()+offset);
  return current.toISOString().slice(0,10);
}

try {
  const [older,newer]=await Promise.all([archive(previous),archive(candidate)]);
  const blank=await database();
  await blank.exec('CREATE DATABASE neondb');
  const template=await blank.dumpDataDir('gzip');
  await blank.close();
  databases.delete(blank);
  const source=await database({database:'neondb',loadDataDir:template});
  await source.exec('CREATE ROLE neondb_owner CREATEROLE; GRANT CREATE ON SCHEMA public TO neondb_owner; SET ROLE neondb_owner');
  if((await readFile(join(older.dir,'db','privacy.sql'),'utf8')).includes('promises_today_follows'))schema.splice(schema.indexOf('privacy'),0,'today','staff-mfa');
  for(const file of schema)await source.exec(await readFile(join(older.dir,'db',file+'.sql'),'utf8'));
  await source.exec('SET ROLE promises_runtime');

  let activeDatabase=source, batches=0;
  neonConfig.fetchEndpoint='https://database.invalid/sql';
  neonConfig.fetchFunction=async (url,{body})=>{
    assert.equal(new URL(url).hostname,'database.invalid');
    const {queries}=JSON.parse(body);
    assert.match(queries[0].query,/^SELECT public\.promises_set_context\(/);
    batches++;
    try {
      const results=await activeDatabase.transaction(async tx=>{
        const values=[];
        for(const {query,params} of queries)values.push(await tx.query(query,params,{rowMode:'array',parsers}));
        return values;
      });
      return Response.json({results});
    } catch ({code,message}) {
      return Response.json({code,message},{status:400});
    }
  };
  const sql=neon(env.DATABASE_URL), prior=older.build(sql), next=newer.build(sql);
  let activeApi=prior;
  server=createServer(async (req,res)=>{
    try {
      const data=[];
      for await(const chunk of req)data.push(chunk);
      if(data.length)req.body=Buffer.concat(data).toString('utf8');
      res.status=function(code){this.statusCode=code;return this;};
      res.json=function(body){this.setHeader('content-type','application/json');this.end(JSON.stringify(body));};
      await activeApi(req,res);
    }catch{
      res.statusCode=500;
      res.end(JSON.stringify({error:'Rehearsal route failed'}));
    }
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  let requests=0;
  async function request(user,route,{method='GET',body,status=200,mfa=false}={}){
    const response=await fetch(base+route,{
      method,headers:{...(user&&{authorization:'Bearer '+(mfa?'mfa':'low')+'-'+user}),
        ...(body&&{'content-type':'application/json'})},...(body&&{body:JSON.stringify(body)})
    });
    requests++;
    const data=await response.json();
    assert.equal(response.status,status,`${method} ${route}: ${JSON.stringify(data)}`);
    assert.equal(response.headers.get('cache-control'),'private, no-store');
    return data;
  }
  const journey=user=>request(user,'/v1/me');
  const entries=path=>path.history.map(({day,reflection})=>[day,reflection]).sort();
  const save=(user,reflection,when=day(),path='/v1/entries')=>request(user,path,{
    method:'POST',body:{day:when,moodId:'worried',ref:'Psalm 46:1',reflection,expectedRevision:'new'}
  });
  async function setup(user,name,goal){
    const {version}=await request(user,'/v1/operations');
    await request(user,'/v1/operations',{method:'POST',body:{action:'consent',version,accepted:true,privacy:true,training:false}});
    await request(user,'/v1/me',{method:'PUT',body:{profile:{name,goal}}});
  }
  async function records() {
    const [a,b]=await Promise.all([journey(alice),journey(bob)]);
    return {alice:{profile:a.profile,entries:entries(a)},bob:{profile:b.profile,entries:entries(b)}};
  }
  async function assertRoles(scoped) {
    assert.equal((await request(admin,'/v1/cockpit',{mfa:true})).role,'admin');
    assert.equal((await request(admin,'/v1/cockpit',{status:403})).code,'mfa_required');
    assert.equal((await request(bob,'/v1/cockpit',{mfa:true,status:403})).code,'staff_required');
    await request(null,'/v1/me',{status:401});
    const a=scoped(sql,{userId:alice},env), b=scoped(sql,{userId:bob},env);
    const readable=await Promise.all([
      a`SELECT owner_id FROM promises_profiles`,
      b`SELECT owner_id FROM promises_profiles`
    ]);
    assert.deepEqual(readable,[[{owner_id:alice}],[{owner_id:bob}]]);
    await assert.rejects(()=>Promise.resolve(a`INSERT INTO promises_profiles(owner_id,profile) VALUES (${bob},'{}')`),{code:'42501'});
    assert.throws(()=>a.transaction([b`SELECT 1`]),/Mismatched database context/);
    const unscoped=await activeDatabase.query('SELECT owner_id FROM promises_profiles');
    assert.deepEqual(unscoped.rows,[],'the reused runtime connection carries no last request’s account');
    const settings=await activeDatabase.query(`SELECT current_user AS role,
      nullif(current_setting('app.user_id',true),'') AS account,
      nullif(current_setting('app.ops_role',true),'') AS staff`);
    assert.deepEqual(settings.rows,[{role:'promises_runtime',account:null,staff:null}]);
  }

  await setup(alice,'Synthetic Alice',3);
  await setup(bob,'Synthetic Bob',5);
  await Promise.all([save(alice,'Snapshot entry A',day(-4)),save(bob,'Snapshot entry B',day(-4))]);
  const checkpoint=await records();
  await assertRoles(older.scopedNeon);

  await source.exec('RESET ROLE');
  const backupAt=performance.now();
  const backup=await source.dumpDataDir('gzip');
  const backupMs=performance.now()-backupAt;
  const digest=createHash('sha256').update(Buffer.from(await backup.arrayBuffer())).digest('hex');
  await source.exec('SET ROLE promises_runtime');
  await save(alice,'After isolated backup',day(-3));
  const sourceAfterSnapshot=await records();
  assert.equal(sourceAfterSnapshot.alice.entries.length,2);

  const restoreAt=performance.now();
  const restored=await database({database:'neondb',loadDataDir:backup});
  assert.equal((await restored.query('SELECT current_database() AS name')).rows[0].name,'neondb');
  await restored.exec('SET ROLE promises_runtime');
  activeDatabase=restored;
  const readableRestore=await records();
  const restoreAndReadMs=performance.now()-restoreAt;
  assert.deepEqual(readableRestore,checkpoint,'every pre-backup record and its profile survives restore');
  const snapshotAgeMs=performance.now()-backupAt;
  await assertRoles(older.scopedNeon);

  // Exercise the same guarded migration, including its database/owner checks.
  await restored.exec('SET ROLE neondb_owner');
  await restored.exec(await newer.productionSQL());
  await restored.exec('SET ROLE promises_runtime');
  const fromMigratedSchema=await records();
  assert.deepEqual(fromMigratedSchema,checkpoint,'the old API still reads the upgraded schema');

  const cutoverAt=performance.now();
  activeApi=next;
  assert.deepEqual(await records(),checkpoint);
  const cutoverAndReadMs=performance.now()-cutoverAt;
  await assertRoles(newer.scopedNeon);
  await save(bob,'New release write',day(-2));
  const healthyCandidate=await records();
  assert.equal(healthyCandidate.bob.entries.at(-1)[1],'New release write');

  // Inject an unavailable candidate and switch application code back. Keep
  // the upgraded database in place so writes after deployment are retained.
  activeApi=(_,res)=>{res.setHeader('cache-control','private, no-store');res.status(503).json({error:'Synthetic release failure'});};
  await request(alice,'/v1/me',{status:503});
  const rollbackAt=performance.now();
  activeApi=prior;
  assert.deepEqual(await records(),healthyCandidate,'rolling back code does not discard upgraded-schema writes');
  const rollbackAndReadMs=performance.now()-rollbackAt;
  await save(alice,'Previous release write after rollback',day(-1),'/api/entries');
  assert.equal(entries(await journey(alice)).at(-1)[1],'Previous release write after rollback');
  await assertRoles(older.scopedNeon);

  console.log(JSON.stringify({
    previous,candidate,database:'PGlite 0.6.3',requests,neonBatches:batches,
    backupBytes:backup.size,backupSha256:digest,backupMs:Math.round(backupMs),
    restoreAndReadMs:Math.round(restoreAndReadMs),snapshotAgeAtRestoreMs:Math.round(snapshotAgeMs),
    cutoverAndReadMs:Math.round(cutoverAndReadMs),rollbackAndReadMs:Math.round(rollbackAndReadMs),
    checkpointEntryCount:2,checkpointProfiles:2,checkpointEntriesLost:0,intentionalPostBackupEntriesAbsent:1,
    postCutoverEntriesLostOnRollback:0,retainedJournalWriteAfterRollback:true
  },null,2));
} finally {
  if(server){
    const closed=once(server,'close');
    server.close();
    server.closeAllConnections();
    await closed;
  }
  neonConfig.fetchFunction=originalFetch;
  neonConfig.fetchEndpoint=originalEndpoint;
  await Promise.all([...databases].map(db=>db.close()));
  await rm(temporary,{recursive:true,force:true});
}
