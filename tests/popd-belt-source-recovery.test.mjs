import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { fetchPinnedBeltAsset } from "../scripts/sync-popd-belt-assets.mjs";

const commit="a".repeat(40);
const bytes=Buffer.alloc(1024);
bytes.write("RIFF",0);bytes.write("WEBP",8);
const sha=crypto.createHash("sha1").update(Buffer.from(`blob ${bytes.length}\0`)).update(bytes).digest("hex");
const entry={sourcePath:"public/belt-catalog/families/FAM-1/01-main.webp",sha,size:bytes.length};
const pause=async()=>{};
test("raw CDN 503 recovers via exact Git blob without changing pinned bytes",async()=>{
 const calls=[];
 const result=await fetchPinnedBeltAsset(entry,commit,{pause,request:async(url,options)=>{
   calls.push([url,options]);
   return calls.length<3?new Response(null,{status:503}):new Response(bytes);
 }});
 assert.deepEqual(result,bytes);
 assert.match(calls[0][0],new RegExp(commit));
 assert.equal(calls[1][0],calls[0][0]);
 assert.equal(calls[2][0],`https://api.github.com/repos/javanwebi/POPD/git/blobs/${sha}`);
 assert.equal(calls[2][1].headers.Accept,"application/vnd.github.raw+json");
});
test("ordinary raw success does not consume blob API quota",async()=>{
 let count=0;
 const result=await fetchPinnedBeltAsset(entry,commit,{pause,request:async()=>{count++;return new Response(bytes);}});
 assert.deepEqual(result,bytes);assert.equal(count,1);
});
test("mismatched bytes never accepted from either source",async()=>{
 const wrong=Buffer.from(bytes);wrong[20]=1;
 let count=0;
 await assert.rejects(fetchPinnedBeltAsset(entry,commit,{pause,request:async()=>{count++;return new Response(wrong);}}),/GIT_BLOB_SHA_MISMATCH/);
 assert.equal(count,4);
});
test("no asset returned if both providers fail",async()=>{
 let count=0;
 await assert.rejects(fetchPinnedBeltAsset(entry,commit,{pause,request:async()=>{count++;return new Response(null,{status:503});}}),/HTTP_503/);
 assert.equal(count,4);
});
test("invalid source pins rejected before any request",async()=>{
 await assert.rejects(fetchPinnedBeltAsset(entry,"main",{pause,request:async()=>{throw Error("unexpected request");}}),/POPD_BELT_PIN_INVALID/);
});
