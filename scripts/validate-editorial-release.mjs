#!/usr/bin/env node
import {validateArticleRepository} from '../src/article-validation.mjs';
import {requireEditorialReleaseSource} from '../src/editorial-release-scope.mjs';
const root=process.cwd();
const scope=await requireEditorialReleaseSource(root,process.env.OX0_ARTICLE_SOURCE_SHA);
const articles=await validateArticleRepository(root,{requireReady:true,requested:scope.manifestRefs});
if(articles.length!==scope.manifestRefs.length)throw Error('EDITORIAL_RELEASE_SCOPE_NOT_APPROVED');
console.log(JSON.stringify({status:'EDITORIAL_RELEASE_SOURCE_READY',articles:articles.length,activationAuthorized:false}));
