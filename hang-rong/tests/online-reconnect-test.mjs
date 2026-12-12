// Kiểm reconnect guard bằng WebSocket giả, import dist thật.
const timers=[];
globalThis.window={
  setTimeout:(fn,ms)=>{const id=timers.length+1;timers.push({id,fn,ms});return id;},
  clearTimeout:()=>{}, setInterval:()=>1, clearInterval:()=>{},
  addEventListener:()=>{},
};
globalThis.document={addEventListener:()=>{},visibilityState:"visible"};
class FakeWS{
  static CONNECTING=0; static OPEN=1; static CLOSING=2; static CLOSED=3;
  static instances=[];
  constructor(url){this.url=url;this.readyState=0;this.sent=[];FakeWS.instances.push(this);}
  send(m){this.sent.push(JSON.parse(m));}
  close(code=1000){this.readyState=3;this.onclose?.({code});}
  open(){this.readyState=1;this.onopen?.();}
  msg(o){this.onmessage?.({data:JSON.stringify(o)});}
}
globalThis.WebSocket=FakeWS;
const {OnlineClient}=await import("../dist/net/online.js");
let pass=0,fail=0;const ck=(n,ok,d="")=>{ok?pass++:fail++;console.log(`${ok?"PASS":"FAIL"} ${n} ${d}`);};

const c=new OnlineClient();
let statuses=[];c.onStatus=(on,note)=>statuses.push(note);
c.connect("ws://x/ws","A",1,"tok");
ck("mở 1 socket",FakeWS.instances.length===1);
c.connect("ws://x/ws","A",1,"tok"); c.reconnectNow();
ck("socket CONNECTING không mở thêm",FakeWS.instances.length===1);
const ws1=FakeWS.instances[0]; ws1.open();
ck("hello gửi sau open",ws1.sent[0]?.type==="hello");
ws1.msg({type:"welcome",id:"p1",account:{cash:1,inventory:{},revenue:0,reputation:0,level:1},players:[]});
ck("welcome -> connected",c.connected===true);
c.reconnectNow();
ck("socket OPEN reconnectNow chỉ ping, không socket mới",
  FakeWS.instances.length===1 && ws1.sent.at(-1)?.type==="ping");
// socket cũ bị thay: đóng ws1 sau khi đã có ws2 không được scheduleRetry
ws1.close(1006);
ck("đóng thường -> hẹn retry",timers.length>=1,`timers=${timers.length}`);
const retryFn=timers.at(-1).fn; retryFn();
ck("retry mở socket 2",FakeWS.instances.length===2);
const ws2=FakeWS.instances[1]; ws2.open();
ws2.msg({type:"welcome",id:"p1",account:{cash:1,inventory:{},revenue:0,reputation:0,level:1},players:[]});
// giả lập sự kiện muộn của socket cũ (handler đã gỡ/guard)
const timersBefore=timers.length;
ws1.onclose?.({code:1006}); ws1.onerror?.();
ck("sự kiện socket cũ bị bỏ qua, không retry thêm",timers.length===timersBefore && c.connected);
// 4001 replaced: không retry
ws2.close(4001);
ck("4001 không scheduleRetry",timers.length===timersBefore,`timers=${timers.length}`);
ck("4001 báo phiên khác",statuses.at(-1)?.includes("phiên khác"),statuses.at(-1));
c.reconnectNow();
ck("bấm Nối lại tay mở socket mới sau 4001",FakeWS.instances.length===3);
const ws3=FakeWS.instances[2]; ws3.open();
ws3.msg({type:"welcome",id:"p1",account:{cash:1,inventory:{},revenue:0,reputation:0,level:1},players:[]});
// watchdog: lùi mốc snapshot 11s rồi resumeCheck qua visibility? gọi private qua bracket
c["lastSnapshotAt"]=performance.now()-11000;
c["watchdog"]();
ck("watchdog đóng socket treo + hẹn reconnect",c.connected===false && timers.length>timersBefore);
console.log(`# online-reconnect: ${pass} PASS / ${fail} FAIL`);
process.exit(fail?1:0);
