import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';

// Decode 8-bit RGB/RGBA screenshots for offline reference comparisons.
export function colors(png,w,h){
  assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.equal(png.readUInt32BE(16),w);
  assert.equal(png.readUInt32BE(20),h);
  const bpp={2:3,6:4}[png[25]];
  assert(bpp&&png[24]===8&&png[28]===0);
  const idat=[];
  for(let i=8;i<png.length;){
    const len=png.readUInt32BE(i);
    if(png.toString('ascii',i+4,i+8)==='IDAT')idat.push(png.subarray(i+8,i+8+len));
    i+=12+len;
  }
  const bytes=inflateSync(Buffer.concat(idat),{maxOutputLength:(w*bpp+1)*h});
  const stride=w*bpp;
  assert.equal(bytes.length,(stride+1)*h);
  const rows=[Buffer.alloc(stride)];
  for(let y=0;y<h;y++){
    const start=y*(stride+1),filter=bytes[start],row=Buffer.alloc(stride),prev=rows[y];
    assert(filter<=4);
    for(let i=0;i<stride;i++){
      const a=i>=bpp?row[i-bpp]:0,b=prev[i],c=i>=bpp?prev[i-bpp]:0;
      const pa=Math.abs(b-c),pb=Math.abs(a-c),pc=Math.abs(a+b-2*c);
      row[i]=bytes[start+i+1]+[0,a,b,(a+b)>>1,pa<=pb&&pa<=pc?a:pb<=pc?b:c][filter];
    }
    rows.push(row);
  }
  const rgb=Buffer.alloc(w*h*3);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    rows[y+1].copy(rgb,(y*w+x)*3,x*bpp,x*bpp+3);
  }
  return rgb;
}
