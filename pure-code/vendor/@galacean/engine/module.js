import * as CoreObjects from '@galacean/engine-core';
import { Loader } from '@galacean/engine-core';
export * from '@galacean/engine-core';
export * from '@galacean/engine-loader';
export * from '@galacean/engine-math';
export * from '@galacean/engine-rhi-webgl';

//@ts-ignore
var version = "1.6.14";
console.log("Galacean Engine Version: " + version);
for(var key in CoreObjects){
    Loader.registerClass(key, CoreObjects[key]);
}

export { version };
