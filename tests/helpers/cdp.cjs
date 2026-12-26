'use strict';
const {spawn}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');

// Dependency-free CDP pipe, restricted to the browser/profile this test starts.
async function browser() {
  const profile=fs.mkdtempSync(path.join(os.tmpdir(),'propan-browser-test-'));
  const log=fs.openSync(path.join(profile,'browser.log'),'w+');
  const executable=process.env.PROPAN_TEST_CHROME||'google-chrome';
  const child=spawn(executable,[
    ...(process.env.PROPAN_TEST_HEADLESS==='1'?['--headless=new']:[]),
    '--user-data-dir='+profile,'--no-first-run','--no-default-browser-check',
    '--remote-debugging-pipe','--ozone-platform='+(process.env.PROPAN_TEST_OZONE||'x11'),
    '--mute-audio','--window-size=1280,800','about:blank'
  ],{stdio:['ignore',log,log,'pipe','pipe']});
  let seq=0,buffer='',session;
  const pending=new Map();
  let failure;
  const closed = new Promise(resolve => child.once('close', resolve));
  function fail(reason) {
    failure = new Error(`Chrome CDP (${executable}): ${reason}`);
    for (const op of pending.values()) {
      clearTimeout(op.timer);
      op.reject(failure);
    }
    pending.clear();
  }
  child.once('error', error => fail(error.message));
  child.once('exit', (code, signal) => fail(signal ? 'signal ' + signal : 'exit code ' + code));
  // A closed startup pipe can report EPIPE before the child delivers its exit code.
  function pipeError(error) {
    if (error.code !== 'EPIPE' && error.code !== 'ECONNRESET') fail(error.message);
  }
  child.stdio[3].on('error', pipeError);
  child.stdio[4].on('error', pipeError);
  function send(method,params={},browserLevel=false) {
    if (failure) return Promise.reject(failure);
    return new Promise((resolve,reject)=>{
      const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method));},15000);
      pending.set(id,{resolve,reject,timer});
      child.stdio[3].write(JSON.stringify({id,method,params,...(!browserLevel&&session?{sessionId:session}:{})})+'\0');
    });
  }
  child.stdio[4].on('data',chunk=>{
    buffer+=chunk;let end;
    while((end=buffer.indexOf('\0'))>=0) {
      const value=buffer.slice(0,end);buffer=buffer.slice(end+1);if(!value)continue;
      const message=JSON.parse(value),op=pending.get(message.id);if(!op)continue;
      pending.delete(message.id);clearTimeout(op.timer);
      if(message.error)op.reject(Error(JSON.stringify(message.error)));else op.resolve(message.result);
    }
  });
  async function evaluate(expression) {
    const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true,userGesture:true});
    if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);
    return result.result.value;
  }
  async function close() {
    if (!failure && child.exitCode === null && child.signalCode === null) {
      const killTimer = setTimeout(() => child.kill('SIGKILL'), 1000);
      try {
        await send('Browser.close', {}, true).catch(() => {});
        await closed;
      } finally {
        clearTimeout(killTimer);
      }
    } else {
      if (child.pid && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      await closed;
    }
    fs.closeSync(log);fs.rmSync(profile,{recursive:true,force:true});
  }
  try {
    const version=await send('Browser.getVersion',{},true);
    const {targetInfos}=await send('Target.getTargets',{},true);
    session=(await send('Target.attachToTarget',{targetId:targetInfos.find(t=>t.type==='page').targetId,flatten:true},true)).sessionId;
    await send('Page.enable');await send('Runtime.enable');await send('Page.bringToFront');
    return {send,evaluate,close,version};
  } catch (error) {
    try {
      const size = fs.fstatSync(log).size;
      const tail = Buffer.alloc(Math.min(size, 4096));
      fs.readSync(log, tail, 0, tail.length, size - tail.length);
      const detail = tail.toString('utf8').trim();
      if (detail) throw new Error(error.message + '\n' + detail, {cause: error});
      throw error;
    } finally {
      await close();
    }
  }
}
module.exports={browser};
