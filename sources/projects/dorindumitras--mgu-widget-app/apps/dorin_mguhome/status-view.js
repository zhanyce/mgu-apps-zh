'use strict';
function count(value,max){return Number.isInteger(value)&&value>=0?Math.min(value,max):0;}
function view(s){
    var phase=s.error?'SERVICE_UNAVAILABLE':s.metadataError?'RESOURCES_ERROR':s.sdkSupported===false?'SDK_UNAVAILABLE':
        !s.widgetConnection?'WIDGET_WAITING':s.publicationError?'WIDGET_SEND_ERROR':
        !s.count?'NO_PROXIES':s.submittedCount!==s.count?'WIDGET_WAITING':s.poolFull?'POOL_FULL':'WIDGET_SENT';
    return{prepared:'SID_MH_PREPARED_'+count(s.count,64),native:'SID_MH_NATIVE_'+count(s.nativeCount,256),status:'SID_MH_'+phase};
}
module.exports={view:view};
