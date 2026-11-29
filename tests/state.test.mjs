import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {state, keys, invalidate, progress, today, validDate, validateRecords} from '../js/state.js';
test('progress counts consecutive executions, not selected drafts',()=>{
 state.executed=[true,false,true,true];state.selections.restaurant='draft';assert.equal(progress(),1);
 state.executed=[true,true,true,true];assert.equal(progress(),4);
});
test('earlier edit clears all downstream executions and confirmation, retaining drafts',()=>{
 state.executed=[true,true,true,true];state.confirmed=true;state.runningCell=2;state.selections.cafe='retained';
 invalidate(0);assert.deepEqual(state.executed,[false,false,false,false]);assert.equal(state.confirmed,false);assert.equal(state.runningCell,null);assert.equal(state.selections.cafe,'retained');assert.equal(progress(),0);
});
test('later edit preserves earlier execution',()=>{state.executed=[true,true,true,true];invalidate(2);assert.deepEqual(state.executed,[true,true,false,false]);});
test('date validation rejects past and malformed dates',()=>{
 for(const date of ['2020-01-01','2027-02-30','2027-13-01','2027-00-01','2027-1-1','',null])assert.equal(validDate(date),false,String(date));
 assert.equal(validDate(today()),true);assert.equal(validDate('2096-02-29'),true);
});
test('local day is obtained explicitly in Ho Chi Minh City',()=>{
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
 const expected=['year','month','day'].map(key=>parts.find(p=>p.type===key).value).join('-');assert.equal(today(),expected);
});
test('datasets reject invalid shapes, metadata and duplicate IDs',()=>{
 for(const data of [{},[null],[{id:'x',name:''}],[{id:'x',name:'Name'},{id:'x',name:'Other'}],[{id:'x',name:'Name',image:{}}]])assert.throws(()=>validateRecords(data));
 assert.deepEqual(validateRecords([]),[]);
});
test('unusual names remain literal dataset values',()=>{const record={id:'stable',name:"Cat's <img src=x onerror=alert(1)>"};assert.equal(validateRecords([record])[0].name,record.name);});
test('all shipped placeholder datasets satisfy the contract',async()=>{
 for(const file of ['restaurants','cafes','activities']){const records=JSON.parse(await readFile(new URL(`../data/${file}.json`,import.meta.url)));validateRecords(records);assert.ok(records.length>=2);assert.ok(records.every(r=>r.name.startsWith('Sample ')));}
 const config=JSON.parse(await readFile(new URL('../data/config.json',import.meta.url)));assert.equal(config.sampleData,true);assert.equal(config.timezone,'Asia/Ho_Chi_Minh');assert.equal(keys.length,4);
});
