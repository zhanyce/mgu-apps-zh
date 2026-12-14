'use strict';
// Small bounded 8-bit RGB/RGBA icon reader. Other PNG formats use the generic
// launcher illustration; no external image decoder is loaded.
var zlib=require('zlib');
function decode(encoded){return new Promise(function(resolve,reject){
    try{
        var png=Buffer.from(encoded,'base64');if(png.length>131072||png.toString('hex',0,8)!=='89504e470d0a1a0a')throw Error('PNG_HEADER');
        var off=8,w=0,h=0,channels=0,parts=[];
        while(off+12<=png.length){var length=png.readUInt32BE(off),kind=png.toString('ascii',off+4,off+8);if(off+12+length>png.length)throw Error('PNG_CHUNK');
            var data=png.slice(off+8,off+8+length);
            if(kind==='IHDR'){if(length!==13||data[8]!==8||data[10]||data[11]||data[12])throw Error('PNG_FORMAT');w=data.readUInt32BE(0);h=data.readUInt32BE(4);channels=data[9]===6?4:data[9]===2?3:0;}
            if(kind==='IDAT')parts.push(data);off+=12+length;if(kind==='IEND')break;
        }
        if(!channels||!w||!h||w>512||h>512||!parts.length)throw Error('PNG_FORMAT');
        var expected=(w*channels+1)*h,inflate=zlib.createInflate(),chunks=[],size=0,done=false;
        function fail(e){if(!done){done=true;inflate.destroy();reject(e);}}
        inflate.on('error',fail);inflate.on('data',function(d){size+=d.length;if(size>expected)return fail(Error('PNG_LIMIT'));chunks.push(d);});
        inflate.on('end',function(){if(done)return;try{
            if(size!==expected)throw Error('PNG_SIZE');var raw=Buffer.concat(chunks),rgba=new Uint8Array(w*h*4),stride=w*channels,previous=Buffer.alloc(stride);
            for(var y=0;y<h;y++){
                var filter=raw[y*(stride+1)],row=raw.slice(y*(stride+1)+1,(y+1)*(stride+1));if(filter>4)throw Error('PNG_FILTER');
                for(var x=0;x<stride;x++){
                    var a=x>=channels?row[x-channels]:0,b=previous[x],c=x>=channels?previous[x-channels]:0,v=0;
                    if(filter===1)v=a;if(filter===2)v=b;if(filter===3)v=Math.floor((a+b)/2);
                    if(filter===4){var estimate=a+b-c,da=Math.abs(estimate-a),db=Math.abs(estimate-b),dc=Math.abs(estimate-c);v=da<=db&&da<=dc?a:db<=dc?b:c;}
                    row[x]=(row[x]+v)&255;
                }
                for(var px=0;px<w;px++){var at=(y*w+px)*4,src=px*channels;rgba[at]=row[src];rgba[at+1]=row[src+1];rgba[at+2]=row[src+2];rgba[at+3]=channels===4?row[src+3]:255;}
                previous=row;
            }
            done=true;resolve({w:w,h:h,data:rgba});
        }catch(e){fail(e);}});inflate.end(Buffer.concat(parts));
    }catch(e){reject(e);}
});}
module.exports={decode:decode};
