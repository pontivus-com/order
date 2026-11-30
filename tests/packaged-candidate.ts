// Exercise the genuine production build and release packaging path against a
// private exact Git-visible candidate, not the source checkout or a fake app.
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { captureCandidate, materializeStageInspectionWorkspace, resolveHeadCommit } from "../src/shell/repository.ts";
import { GitCommitSchema } from "../src/core/contracts.ts";
import { canonicalJson } from "../src/core/canonical.ts";

export const command=(cwd:string,argv:readonly string[]):string=>{
  const result=spawnSync(argv[0]!,argv.slice(1),{cwd,encoding:"utf8",maxBuffer:16*1024*1024,timeout:240_000});
  if(result.error||result.status!==0)throw new Error(argv[0]+" "+argv.slice(1).join(" ")+" failed: "+(result.stderr||String(result.error)));
  return result.stdout.trim();
};

export const packageCandidate=async(root:string,source:string)=>{
  const before=await captureCandidate(source);
  const baseline=await resolveHeadCommit(source);
  const checkout=join(root,"candidate-source");
  await materializeStageInspectionWorkspace(source,checkout,baseline);
  const observed=await captureCandidate(checkout);
  if(observed.patchSha256!==before.patchSha256||canonicalJson(observed.changedPaths)!==canonicalJson(before.changedPaths))
    throw new Error("private candidate does not equal admitted source delta");
  // A governed dirty candidate is committed only in the isolated test
  // checkout; its original baseline/delta remain the evidence identity.
  if(observed.changedPaths.length!==0){
    command(checkout,["git","add","-A"]);
    command(checkout,["git","-c","user.name=Order certification","-c","user.email=certification@example.invalid","commit","-qm","exact certification candidate"]);
  }
  const sourceCommit=GitCommitSchema.parse(command(checkout,["git","rev-parse","HEAD"]));
  const app=buildDistribution(root,checkout,sourceCommit,true);
  const after=await captureCandidate(source);
  if(await resolveHeadCommit(source)!==baseline||before.patchSha256!==after.patchSha256||
      canonicalJson(before.changedPaths)!==canonicalJson(after.changedPaths))
    throw new Error("source candidate changed during packaging");
  return {app,sourceCommit,baseline,patchSha256:before.patchSha256,changedPaths:before.changedPaths};
};

const buildDistribution=(root:string,checkout:string,sourceCommit:string,verifyCatalog:boolean)=>{
  command(checkout,["bun","ci"]);
  command(checkout,["node","node_modules/vite/bin/vite.js","build"]);
  const output=join(root,"release");
  command(checkout,["bun","scripts/package-release.ts",output]);
  const extracted=join(root,"distribution");mkdirSync(extracted);
  command(extracted,["tar","-xzf",join(output,"pontivus-order.tar.gz"),"-C",extracted]);
  const app=join(extracted,"order");
  command(app,["bun","ci"]);
  const release=JSON.parse(readFileSync(join(app,"RELEASE.json"),"utf8"));
  if(release.gitCommit!==sourceCommit)throw new Error("packaged candidate source identity differs");
  if (verifyCatalog) command(app,["bun","scripts/generate-authority-catalog.ts","verify",app,sourceCommit]);
  return app;
};

// Historical evidence is a distinct, unmodified package, never the candidate.
export const historicalSourceCommit="7c686470756d35a52ea5f13ffaeaef872f63b231";
export const packageHistoricalCandidate=async(root:string,source:string)=>{
  const checkout=join(root,"historical-source");
  command(root,["git","clone","--no-hardlinks","--no-local",source,checkout]);
  command(checkout,["git","checkout","--detach",historicalSourceCommit]);
  if(await resolveHeadCommit(checkout)!==historicalSourceCommit)throw new Error("Historical source identity differs");
  const captured=await captureCandidate(checkout);
  if(captured.changedPaths.length!==0)throw new Error("Historical checkout not pristine");
  const app=buildDistribution(root,checkout,historicalSourceCommit,false);
  return {app,sourceCommit:historicalSourceCommit,baseline:historicalSourceCommit,patchSha256:captured.patchSha256,changedPaths:captured.changedPaths};
};
