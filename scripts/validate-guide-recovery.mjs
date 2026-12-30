#!/usr/bin/env node
import {readFile} from 'node:fs/promises';
import {validateArticleRepository} from '../src/article-validation.mjs';
import {GUIDE_MANIFEST,GUIDE_RECOVERY,requireGuideRecoveryDispatch,requireApprovedGuideRecoverySource} from '../src/approved-guide-recovery-source.mjs';
const env=process.env,root=process.cwd();
const event=JSON.parse(await readFile(env.GITHUB_EVENT_PATH,'utf8'));
const {context}=requireGuideRecoveryDispatch({kind:'dispatch',env,event,manifestRef:GUIDE_RECOVERY,operation:env.OX0_ARTICLE_OPERATION,previousSha:env.OX0_ARTICLE_PREVIOUS_SHA});
await requireApprovedGuideRecoverySource(root,context.sourceSha);
const articles=await validateArticleRepository(root,{requireReady:true,requested:[GUIDE_MANIFEST]});
if(articles.length!==1)throw Error('GUIDE_RECOVERY_SCOPE_NOT_APPROVED');
console.log(JSON.stringify({status:'GUIDE_RECOVERY_SOURCE_READY',articles:1,activationAuthorized:false}));
