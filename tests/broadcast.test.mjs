import test from 'node:test';
import assert from 'node:assert/strict';
import { probabilities } from '../js/wheel-chances.js';
import { readPool } from '../js/pool-transfer.js';
import { TwitchChat } from '../js/twitch.js';

test('equal chances with missing or identical ratings', () => {
  for (const value of [null, 0, 5]) {
    assert.deepEqual(probabilities([value, value], false), [.5,.5]);
    assert.deepEqual(probabilities([value, value], true), [.5,.5]);
  }
});

test('high ratings improve winning odds and reduce elimination risk', () => {
  for (let size=2; size<=24; size++) {
    const values=Array.from({length:size}, (_,i)=>i+1);
    for (const elimination of [false,true]) {
      const chances=probabilities(values,elimination);
      assert(Math.abs(chances.reduce((a,b)=>a+b,0)-1)<1e-12);
      assert.equal(chances[0]>chances.at(-1),elimination);
      assert(chances.every(p=>p>=.5/size));
    }
  }
});

const code=i=>'ABC'[i];
test('classic pool keeps owner, ratings and hidden flag',()=>{
  const [g]=readPool({games:[{appid:'400',nsfwOverride:true,addedBy:{id:'17',name:'Test'}}],ratings:{400:{streamer:3,votes:{42:5}}}},code);
  assert.equal(g.owner,'17');
  assert.equal(g.hidden,true);
  assert.equal(g.streamer,3);
  assert.equal(g.votes[42],5);
});
test('pool rejects fake IDs, duplicate games and duplicate codes',()=>{
  for (const games of [[{appid:'-1'}],[{appid:1},{appid:1}],[{appid:1,code:'A'},{appid:2,code:'A'}]]) {
    assert.throws(()=>readPool({games},code));
  }
});
test('Twitch messages retain stable IDs, timestamps and channel isolation',()=>{
  const seen=[];
  const chat=new TwitchChat({onMessage:m=>seen.push(m)});
  chat.channel='abc';
  chat.handle('@user-id=42;display-name=A;tmi-sent-ts=123 :user!a PRIVMSG #abc :!A4');
  chat.handle('@user-id=42;display-name=B :user!a PRIVMSG #other :!A3');
  assert.equal(seen.length,1);
  assert.equal(seen[0].userId,'42');
  assert.equal(seen[0].sentAt,123);
  assert.equal(seen[0].text,'!A4');
});
