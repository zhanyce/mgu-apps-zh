'use strict';
var net=require('net');
function request(op,args,timeout,socketPath){return new Promise(function(resolve,reject){
    var socket=net.createConnection(socketPath||'/dev/shm/mgu-home/control.sock'),buffer='',done=false;
    function finish(error,value){if(done)return;done=true;socket.destroy();error?reject(error):resolve(value);}
    socket.setTimeout(timeout||5000,function(){finish(Error('TIMEOUT'));});socket.on('error',function(e){finish(e);});
    socket.on('connect',function(){socket.write(JSON.stringify({op:op,args:args||{}})+'\n');});
    socket.on('data',function(data){buffer+=data.toString('utf8');if(Buffer.byteLength(buffer)>524288)return finish(Error('RESPONSE_LIMIT'));
        var n=buffer.indexOf('\n');if(n<0)return;try{var value=JSON.parse(buffer.slice(0,n));if(!value.ok)throw Error(value.error);finish(null,value.value);}catch(e){finish(e);}});
    socket.on('end',function(){if(!done)finish(Error('INCOMPLETE_RESPONSE'));});
});}
if(require.main===module)request('status').then(function(s){console.log(JSON.stringify(s,null,2));},function(e){console.error(e.message);process.exitCode=1;});
module.exports={request:request};
