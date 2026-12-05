const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const code=fs.readFileSync(path.join(__dirname,'../api/ask.js'),'utf8');
 const {default:handler}=await import('data:text/javascript,'+encodeURIComponent(code));
 async function call(body,method='POST'){const result={statusCode:200};const res={status(code){result.statusCode=code;return this},json(value){result.body=value;return this}};await handler({method,body},res);return result;}
 assert.equal((await call({},'GET')).statusCode,405);assert.equal((await call({})).statusCode,400);assert.equal((await call({question:'   '})).statusCode,400);assert.equal((await call({question:'x'.repeat(2001)})).statusCode,400);
 delete process.env.OPENROUTER_KEY;assert.equal((await call({question:'QA'})).statusCode,503);
 process.env.OPENROUTER_KEY='qa-placeholder-not-a-real-key';
 global.fetch=async()=>({ok:false,status:429});assert.equal((await call({question:'QA'})).statusCode,502);
 global.fetch=async()=>({ok:true,json:async()=>({choices:[]})});assert.equal((await call({question:'QA'})).statusCode,502);
 global.fetch=async()=>{throw new Error('QA simulated network failure')};assert.equal((await call({question:'QA'})).statusCode,502);
 let request;global.fetch=async(url,options)=>{request=JSON.parse(options.body);return {ok:true,json:async()=>({choices:[{message:{content:'QA answer'}}]})}};
 const success=await call({question:'  QA question  ',context:{income:1000}});assert.equal(success.statusCode,200);assert.equal(success.body.answer,'QA answer');assert(request.messages[1].content.endsWith('QA question'));assert(request.messages[1].content.includes('1000'));
 console.log('AI API mocked checks passed: request validation, missing configuration, provider failures, empty replies, trimmed questions and successful responses. No live external requests made.');
})().catch(error=>{console.error(error.stack);process.exit(1)});
