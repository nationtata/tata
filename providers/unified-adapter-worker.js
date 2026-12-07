"use strict";
const {parentPort,workerData}=require("node:worker_threads");
(async()=>{try{const {file,query}=workerData;const mod=require(file);if(typeof mod.getStreams!=="function")return parentPort.postMessage([]);const result=await mod.getStreams(query.id,query.type,query.season,query.episode);parentPort.postMessage(result);}catch{parentPort.postMessage([]);}})();
