const $ = (id) => document.getElementById(id),
  esc = (v) =>
    String(v ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll('"', "&quot;")
      .replaceAll(">", "&gt;");
const stages = ["入组", "闻香访谈", "制图质检", "重闻回忆", "双图共创", "归档"];
const questions = {
  "物源": "在您想到的情景里，这股味道是从哪里来的？",
  "环境": "您当时在哪里？周围是什么样的？",
  "年代": "那大约是什么时候？您当时多大，或处在人生哪个阶段？",
  "人物关系": "当时有谁在场？他们和您是什么关系？",
  "动作": "当时发生了什么？您记得最清楚的是哪一刻？",
  "物件": "有什么东西让您印象特别深？还记得它的样子吗？"
};
let cfg,
  info,
  pid,
  s,
  plan,
  jobs = {},
  pending = Promise.resolve(),
  delay,
  working = false,
  slot = 0,
  last = "";
const now = () => Date.now(),
  elapsed = (t) => Math.max(0, Math.round((now() - t) / 1000)),
  fail = (m) => {
    throw Error(m);
  },
  requireOk = (b, m) => {
    if (!b) fail(m);
  },
  err = (e) => {
    $("msg").textContent = e.message || e;
  };
async function api(url, data) {
  return labAPI(url,{...data,pid});
}
function save() {
  clearTimeout(delay);
  const current = s,
    id = pid;
  if (!current?.start) return Promise.resolve();
  $("save").textContent = "保存中…";
  const task = pending.then(async () => {
    if (current !== s || pid !== id) return;
    current.rev = await api("/save", { session: current });
    $("save").textContent = "已保存至本浏览器";
  });
  pending = task.catch((e) => {
    err(e);
    $("save").textContent = "保存失败";
  });
  return task;
}
async function screen(text, key, pair = false) {
  const id = await api("/screen", { text, key, pair });
  if (!key) return;
  for (let i = 0; i < 250; i++) {
    await new Promise((done) => setTimeout(done, 100));
    const stamp = await api("/received", { id });
    if (stamp) return stamp;
  }
  fail("展示端未确认画面。请保持展示页在前台，再重新显示。");
}
const rec = () => plan.trials[s.index],
  get = (r) => s.items[r.key],
  cur = () => get(rec()),
  btn = (id, txt, style = "") =>
    '<button data-act="' + id + '" class="' + style + '">' + txt + "</button>",
  main = (id, txt) => btn(id, txt, "main");
function obj(path) {
  let keys = path.split("."),
    k = keys.pop();
  return [keys.reduce((o, n) => o[n], s), k];
}
function field(path, title, type = "", options = []) {
  let [o, k] = obj(path),
    v = o[k] ?? "",
    tag = 'data-field="' + path + '"';
  if (type === "check")
    return (
      "<label class=check><input type=checkbox " +
      tag +
      (v ? " checked" : "") +
      "> " +
      title +
      "</label>"
    );
  let html =
    type === "area"
      ? "<textarea " + tag + ">" + esc(v) + "</textarea>"
      : type === "pick"
        ? "<select " +
          tag +
          ">" +
          ["", ...options]
            .map(
              (x) =>
                '<option value="' +
                esc(x) +
                '" ' +
                (x === v ? "selected" : "") +
                ">" +
                esc(x || "请选择") +
                "</option>",
            )
            .join("") +
          "</select>"
        : "<input " + tag + ' value="' + esc(v) + '">';
  return "<label>" + title + html + "</label>";
}
const pick = (p, l, a) => field(p, l, "pick", a),
  check = (p, l) => field(p, l, "check"),
  area = (p, l) => field(p, l, "area"),
  row = (...v) => "<div class=row>" + v.join("") + "</div>",
  box = (title, html) =>
    "<article><h2>" + title + "</h2>" + html + "</article>",
  quote = (t) => "<div class=quote><small>照读　</small>" + t + "</div>",
  path = (r) => "items." + r.key + ".";
const status = (j) => j?.status || "未生成";
const jobLabel=j=>j?.status==="失败" && j.error?.includes("ModelNotOpen")?"模型未开通":status(j);
const scentNames=JSON.parse(py.runPython('json.dumps({r[1]:r[2] for r in rows(1)})'));
const scentLabel=r=>r.code+" "+(scentNames[r.code]||"");
const label12=r=>scentLabel(r)+" / 经历 "+r.event;
const base12=r=>get(r).base||r.code;
const rel12=t=>["核心冲突","缺少细节","相容"].find(h=>t.clues.some(c=>c.yes&&c.key&&c.visible&&c.rel===h))||"证据不足";
function sync12(){
 plan=JSON.parse(JSON.stringify(cfg.plans[pid]));
 if(s.allocation12){
  for(const r of plan.trials)Object.assign(r,s.allocation12[r.key]);
  if(s.phase>=2)plan.trials.sort((a,b)=>a.position-b.position);
 }
}
const availableTests=()=>plan.trials.filter(r=>!get(r).interviewMissing);
function observedRelations(){
 const items=availableTests().map(get).filter(t=>t.lockedRelation);
 return '<div class=row>实际记录'+["相容","缺少细节","核心冲突","证据不足"].map(h=>'<span class=badge>'+h+'　'+items.filter(t=>t.lockedRelation===h).length+' 段</span>').join('')+'</div>';
}
function gallery12(r,t){
 return '<details><summary>实验员核对基准图　'+esc(scentLabel(r))+'</summary><img style="width:100%" data-photo="base/'+r.code+'"></details>';
}
function initial() {
  let items = {};
  for (let r of plan.trials)
    items[r.key] = {
      qs: r.questions.map(() => ({})),
      clues: [],
      relation: "证据不足",
    };
  return { pid, items, index: 0, phase: 0, pairs: [] };
}
async function load(id) {
  if (voice.active||working){$("seat").value=pid;return err("请先结束录音或等待保存")}
  voice.enabled=false;
  if (s?.start) await save();
  step=probe=0; editing = false;
  if(pid&&pid!==id)await rotateRoom();
  pid = id;
  plan = cfg.plans[id];
  await screen("请稍候");
  s = await api("/session/" + pid);
  if (!s.start){s = initial();incoming=null;}
  sync12();
  localStorage.setItem("lastSeatABC9N9", pid);
  jobs = await api("/jobs/" + pid);
  slot = 0;
  render();
  if(s.phase===3 && !cur().missing){
    if(cur().end) await (odorOnly()?screen("请休息片刻"):askRating(cur().activeScale||remaining(cur())));
    else if(cur().show) await screen("请稍候",rec().key);
  }
}
function render() {
  $("top").innerHTML =
    "<section><div class=row><b>参与者</b><select id=seat>" +
    Object.keys(cfg.plans)
      .map(
        (id) =>
          "<option " +
          (id === pid ? "selected" : "") +
          ' value="' +
          id +
          '">' +
          id +
          (cfg.sessions[id] != null ? "　" + stages[cfg.sessions[id]] : "") +
          "</option>",
      )
      .join("") +
    "</select><span id=save>" +
    (s.start ? "本机会话" : "未开始") +
    "</span></div>" +
    row(
      false?btn("mic",voice.active?"● 录音中":voice.enabled?"录音已开启":"录音转写",voice.enabled?"selected":""):"",
      '<button id="prefs">设置</button>', "<span id=clock></span>",
      s.start ? '<a id=export href="/export/' + pid + '">导出 ZIP</a>' : "",
      s.phase > 0 && s.phase < 5 ? btn("stop", "中止并存档") : "",
    ) +
    "</section><nav>" +
    stages
      .map(
        (a, i) =>
          '<span class="' +
          (s.phase === i ? "on" : "") +
          '">' +
          (i + 1) +
          "　" +
          a +
          "</span>",
      )
      .join("") +
    "</nav>";
  $("prefs").onclick=connectScreen;
  $("seat").onchange = async (e) => load(e.target.value).catch(err);
  $("app").innerHTML = [setup, interview, review, single, pairs, archive][
    s.phase
  ]();
  tick();
}
function setup() {
  return (
    box(
      (cfg.practice ? "【演练】" : "") + "九气味联合实验",
        quote("今天先请您闻九种气味，想到什么经历就讲什么。休息后，我们会请您再闻这些气味，讲讲您那时想起的事。有时您还会看到一张图，讲完后请给图打分。最后请您比较两对图片。您随时可以休息或结束。") +
        "<p>样品顺序　"+(plan.trials.filter(x=>x.event==="01").map(x=>'<span style="display:inline-block">'+esc(scentLabel(x))+'</span>').join(" → "))+"</p>" +
        ruleSetup()+main("start", "开始闻香访谈"),
    )
  );
}
let step=0, probe=0;
const catNames=Object.keys(questions);
let incoming=null;
function ruleSetup(){
 return cfg.practice?'<details><summary>追问方式　'+(s.adapt?'自适应演练':'完整采集')+'</summary>'+check("adapt","自适应演练")+ '<label>导入复算生成的候选规则（可选）<input type="file" accept=".json" id="ruleFile"></label><small id="ruleName">默认按预排顺序，跳过已确认的内容</small></details>':"";
}
function qstate(t,r){
 return r.questions.map((q,i)=>t.qs[i].status||t.states?.[q]||"未提及")
}
function planNext(t,r){
 const rule=s.rule||{},states=qstate(t,r);
 const pool=r.questions.map((q,i)=>({q,i,st:states[i]})).filter(x=>!t.qs[x.i].status);
 const active=pool.filter(x=>x.st==="未提及"&&(rule.topics||catNames).includes(x.q));
 const clarify=pool.filter(x=>x.st==="待澄清");
 const scores=q=>rule.mode==="固定"?[-1,-1]:rule.scores?.[q]||[-1,-1];
 active.sort((x,y)=>scores(y.q)[0]-scores(x.q)[0]||scores(y.q)[1]-scores(x.q)[1]||x.i-y.i);
 const count=t.qs.filter(q=>!q.clarify&&(q.seq||q.status==="已追问")).length;
 const candidates=[...clarify,...(count<(rule.limit??6)?active:[])];
 return {states:Object.fromEntries(r.questions.map((q,i)=>[q,states[i]])),options:candidates.map(x=>x.q),index:candidates[0]?.i??-1,why:clarify.length?"优先澄清":count>=(rule.limit??6)?"达到题数上限":!active.length?"无剩余候选":scores(active[0].q)[0]>=0?"按追问效率":"按预排顺序"};
}
function trace(t,r,event,item="",source=""){
 const a=planNext(t,r);
 (t.trace??=[]).push({...a,event,item,source,time:now(),sec:+t.qs.reduce((v,q)=>v+(+q.sec||0),0).toFixed(3),suggested:a.options[0]||""});
}
function stepAuto(t,r){
 const a=planNext(t,r);
 trace(t,r,"建议");
 if(a.index<0){
  t.stopReason=a.why;t.qs.forEach((u,i)=>{if(!u.status){u.byRule=true;u.status=({"已说清":"自发覆盖","拒答":"拒答"})[t.states?.[r.questions[i]]]||"未执行"}});step=2;
 }else{delete t.stopReason;probe=a.index;step=1}
}
function statusPanel(t,r){
 let a=planNext(t,r);
 return '<div class="card" id="coveragePanel"><b>线索状态</b>　<small>点选已说清的类别，再点可改为待澄清或拒答</small>'+
 row(...r.questions.map((q,i)=>btn("state:"+i,q+"　"+a.states[q],a.states[q]==="未提及"?"":"selected")))+
 (s.adapt?'<p>下一题　<b>'+esc(a.options[0]||"进入确认")+'</b>　'+a.why+'</p>':"")+'</div>';
}
function targetsFor(t){
 const list=t.clues.map((c,i)=>{
 const op=c.rel==="核心冲突"?"替换":c.rel==="缺少细节"?"补充":c.rel==="相容"&&c.focus?"突出":"保留";
 const ok=!!(c.yes&&c.key&&c.visible&&c.rel===rel12(t)&&op!=="保留"&&!c.blocked);
 const pref=s.adapt?s.rule?.prefs?.[c.cat+"/"+op]:null;
 return {i,op,ok,rank:+c.rank||99,level:pref===1?1:pref===-1?-1:0};
 });
 const ok=list.filter(x=>x.ok).sort((a,b)=>Number(b.op==="替换")-Number(a.op==="替换")||a.rank-b.rank||b.level-a.level);
 const first=ok[0],ties=ok.filter(x=>x.rank===first.rank),top=ties.filter(x=>x.level===first.level&&x.op===first.op);
 const suggestion=!first||top.length>1||first.level<0&&first.rank===99?"":String(first.i);
 const why=!first?"沿用基准":top.length>1?"并列，请本人指定":first.rank!==99&&ties.length===1?"本人排序":first.level===1?"经验证的偏好":first.level<0?"由本人决定":ties.length>1?"同等重要时优先替换冲突项":"唯一可调项";
 return {list,suggestion,why,order:ok.map(x=>x.i+1)};
}
function choiceNote(t){
 const a=targetsFor(t);
 return esc((a.suggestion!==""?"建议"+a.list[+a.suggestion].op+"线索 "+(+a.suggestion+1)+"　":"")+a.why);
}
function autoPick(t){
 const a=targetsFor(t);
 if(!t.manual||!a.list[+t.selected]?.ok&&t.selected!==""){t.selected=a.suggestion;t.manual=false}
 const sel=document.querySelector('[data-field$=".selected"]');
 if(sel)sel.value=t.selected||"";
 if($("choiceNote"))$("choiceNote").textContent=choiceNote(t);
}
function interview() {
  let r = rec(),
    t = cur(),
    p = path(r);
  let html =
    (r.event==="01"?quote("您能闻到气味吗？"):"")+
    quote(r.event==="02"?"这个味道还让您想起另一次不同的经历吗？":"闻到这个味道，您想起了什么？") +
    row(
      r.event==="02"?btn("noSecond","没有第二段经历"):btn("odor", "在平板上显示「请闻一闻」"),
      pick(p + "smell", "可闻性　", ["能", "不确定", "不能"]),
      btn("free", "开始自由讲述"),
      btn("freeEnd", "结束讲述"),
      "<span id=free></span>",
    ) +
    '<small>说出气味名称后停顿时，追问一次</small>'+quote("还想到了什么吗？")+
    area(p + "story", "自由讲述原话") +playClips(t,"story")+
    (s.audio?field(p+"initialRecord","首次访谈录音编号"):"") +
    field(p + "missing", "无法继续时填写原因（跳过本次）") +
    (t.story?statusPanel(t,r):"")+row(main("step:1","继续追问 →"),btn("omit","按原因跳过本次"));
  let qs = r.questions
    .map((q, i) => {
      if(i!==probe) return "";
      let a = p + "qs." + i + ".",
        u = t.qs[i];
      return (
        "<div class=card><b>" +
        (i + 1) +
        "　" +
        q +
        "</b>　" +
        quote(t.states?.[q]==="待澄清"?"您说的这一点具体指什么？":questions[q]) +
        row(
          pick(a + "status", "", [
            "已追问",
            "自发覆盖",
            "记不清",
            "拒答",
            "未执行",
          ]),
          btn("timer:" + i, u.started ? "结束计时" : "开始计时"),
          field(a + "sec", "秒"),
          field(a + "quote", "回答原话"),
          btn("capture:" + i, "提取并下一题"),
        ) +playClips(t,"q"+i)+
        "</div>"
      );
    })
    .join("");
  return (
    box("闻香访谈　" + (Math.floor(s.index/2)+1) + " / 9　" + label12(r),
      row(...["① 自由讲述","② 逐项追问","③ 线索确认"].map((x,i)=>btn("step:"+i,x,i===step?"selected":""))) +
      (step===0?html:"")) +
    (step===0?"":step===1?box(
      s.adapt?"自适应追问":"候选追问　"+(probe+1)+" / "+r.questions.length,
      statusPanel(t,r)+
        (s.adapt?"":row(...r.questions.map((q,i)=>btn("probe:"+i,q,i===probe?"selected":"")))) +
        qs + row(main("forward",!s.adapt&&probe===r.questions.length-1?"进入确认":"下一题 →"),
        btn("skip","其余未填项记为未执行并确认"),"<small>已提取 "+t.clues.length+" 条线索</small>"),
    ):
    box(
      "看图前逐条确认",
      gallery12(r,t)+"<small>先复述参与者的原话</small>"+quote("我理解得对吗？如果少了这一点，您还能认出是自己经历的那件事吗？") +
        "<small>多条关键线索时</small>"+quote("这些内容里，哪一点最能帮您认出这件事？请按重要程度排一排。")+
        '<details><summary>实验员判定场景关系</summary><p>相容　关键内容已呈现。询问“画面里已有的这些内容，您最希望哪一处更清楚？”记录本人确认的突出目标。</p><p>缺少细节　场景成立，补上本人确认的关键内容。</p><p>核心冲突　画面与本人经历在同一处矛盾，替换冲突内容。</p><p>两种情况并存时优先处理冲突。依据不足时选“证据不足”。</p></details>'+
        '<details><summary>补充原话</summary>'+area(p+"confirmNotes","确认时补述")+'</details>' +
        '<div class="story">'+esc(t.story)+'</div>' +
        btn("add:free", "从自由讲述添加线索") +
        t.clues
          .map((c, i) => {
            let a = p + "clues." + i + ".";
            return (
              '<div class="card clue">' +
              row(
                "<b>线索 " + (i + 1) + "</b>",
                '<span class="badge">来源　'+esc(c.source)+'</span>',
                pick(a + "cat", "类别", r.questions),
                pick(a+"rank","本人排序（1 优先）",Array.from({length:t.clues.length},(_,j)=>String(j+1))),check(a+"blocked","无法单改"),
                btn("del:" + i, "移除"),
              ) +
              row(
                field(a + "quote", "原话片段"),
                field(a + "base", "基准对应内容"),
                pick(a + "rel", "关系", [
                  "相容",
                  "缺少细节",
                  "核心冲突",
                  "证据不足",
                ]),
              ) +
              row(
                btn("keyClue:"+i,"三项均符合"), check(a + "yes", "本人确认"),
                check(a + "key", "影响辨认"),
                check(a + "visible", "可成像"),
              ) +
              '<div class="target" '+(["核心冲突","缺少细节","相容"].includes(c.rel)?"":"hidden")+'>'+'<div class="focusOption" '+(c.rel==="相容"?"":"hidden")+'>'+check(a+"focus","本人希望突出该处，已确认突出方式")+'</div>'+field(a+"target","具体改动（去标识化）")+'</div>' +
              "</div>"
            );
          })
          .join("") +
        row(
          btn("confirmTime", t.confirmStart ? (t.confirmSec==null?"结束确认计时":"重新计时"):"开始确认计时"),
          "<small>根据关键线索自动汇总整体关系，核心冲突优先。</small>",
        ) +
        '<p id="choiceNote">'+choiceNote(t)+'</p>'+field(p+"choiceReason","本人指定或沿用原因（选填）")+
        '<label>选定一个关键调整项 <select data-field="' +
        p +
        'selected"><option value="">沿用基准</option>' +
        t.clues
          .map(
            (c, i) =>
              '<option value="' +
              i +
              '" ' +
              (String(i) === t.selected ? "selected" : "") +
              ">线索 " +
              (i + 1) +
              "</option>",
          )
          .join("") +
        '</select></label><details><summary>实验员核对基准图</summary><img data-photo="base/' +
        base12(r) +
        '"></details><div class=end>' +
        main("lock", "锁定访谈并继续访谈") +
        "</div>",
    )) +
    (s.index ? '<details class="tasks"><summary>后台任务　<span id="progress"></span>　展开质检</summary>'+queue(true)+'</details>' : "")
  );
}
function ready(t, r) {
  return (
    t.passFile &&
    t.passFile === jobs[r.key]?.file &&
    jobs[r.key]?.status === "待质检"
  );
}
function queue(compact=false) {
  return box(
    compact?"任务明细":'后台任务　<span id="progress"></span>', 
    plan.trials
      .filter((r) => get(r).locked)
      .map((r, i) => {
        const t = get(r),
          j = jobs[r.key];
        return (
          "<div class=card>" +
          row(
            "<b>" + label12(r) + "</b>",
            esc(t.relation),
            '<span class=badge id="job' +
              i +
              '">' +
              (t.retryEdit?"已退回":ready(t, r)
                ? "已通过"
                : s.allow && t.prompt
                  ? jobLabel(j)
                  : "沿用基准") +
              "</span>",
            s.allow && t.prompt ? btn("open:" + i, "制图 / 质检") : "",
          ) +
          "</div>"
        );
      })
      .join("") || "完成一段访谈后可并行制图。",
  );
}
function editor(r) {
  const t = get(r),
    j = jobs[r.key],
    p = path(r);
  if(j?.status==="待质检" && !t.retryEdit){
    const target=t.clues[t.selected]?.target||j.prompt;
    return box(label12(r)+"　图片质检",
      "<p>修改目标　"+esc(target)+"</p>"+
      '<div class=grid><div>基准图<img data-photo="base/'+base12(r)+'"></div><div>调整图<img id=candidate data-photo="preview/'+j.file+'"></div></div>'+
      row(field(p+"qc","质检人"),main("approve","目标变化清晰、其余一致　通过"),btn("close","稍后处理"))+
      '<details><summary>退回或重新制图</summary>'+row(pick(p+"note","原因",["未见目标变化","基准已含目标","目标未实现","其他要素改变","画面有瑕疵","其他"]),btn("reject","退回修改"))+field(p+"noteExtra","补充说明")+'</details>'+
      '<details><summary>核对生成指令</summary>'+esc(j.prompt)+'</details>');
  }
  return box(
    label12(r) + "　调整任务",
    area(p + "draft", "修改指令（提交前检查隐私）") +
      row(
        '<a data-link="base/' +
          base12(r) +
          '" download="' +
          base12(r) +
          '.png">下载基准 PNG</a>',
        btn("copy", "复制指令"),
        cfg.ready ? main("generate", "提交编辑服务") : "未配置服务",
        '<label>导入调整图 <input id=upload type=file accept="image/png"></label>',
      ) +
      "<p id=status>" +
      esc(status(j) + "　" + (j?.error || "")) +
      '</p><div class=grid><div>基准图<br><img data-photo="base/' +
      base12(r) +
      '"></div><div>调整图<br>' +
      (j?.status === "待质检"
        ? '<img id=candidate data-photo="preview/' + j.file + '">'
        : "等待生成或导入") +
      "</div></div>" +
      btn("close","返回流程"),
  );
}
function nextQC(){
 return plan.trials.findIndex(r=>jobs[r.key]?.status==="待质检"&&!ready(get(r),r)&&!get(r).retryEdit);
}
function enterQC(i){
 slot=i;editing=true;
 const t=get(plan.trials[i]);
 if(!t.qc && s.reviewer)t.qc=s.reviewer;
}
let editing = false;
function review() {
  return (
    '<div id="quickQC">'+(nextQC()>=0?main("batch","开始连续质检"):"")+'</div>'+
    queue() +
    box(
      "确认两组重闻顺序",
      observedRelations()+"<p>按实际记录安排 "+availableTests().length+" 次回忆测试，分两组重闻。</p>" +
        plan.trials
          .map((r) => {
            let t = get(r);
            return (
              "<div class=card>" +
              row(
                "<b>" + r.position+"　"+label12(r) + "　" + (r.condition==="仅闻香"?"A 无图基线":r.condition==="基准"?"B 基准图":r.condition==="个性化"?"C 个性化图":"跳过") + "</b>",
                t.missing
                  ? "缺失"
                  : r.condition==="仅闻香" ? "空屏" : r.condition==="基准" ? "基准图" : ready(t, r)
                    ? "已备图"
                    : !s.allow
                      ? "未授权"
                      : t.prompt
                        ? "未批准"
                        : "无需调整",
                r.condition==="个性化" && s.allow && t.prompt && !ready(t, r)
                  ? field(path(r) + "fallback", "未出图原因")
                  : "",
              ) +
              "</div>"
            );
          })
          .join("") +
        main("test", "锁定并开始重闻"),
    )
  );
}
const odorOnly=()=>rec().condition==="仅闻香";
const scales={
  match:["刚才的气味和这张图有多搭配？","完全不搭配","非常搭配"],
  familiar:["图里的场景让您觉得有多熟悉？","非常陌生","非常熟悉"],
  natural:["您觉得这张图看起来自然吗？","很不自然","非常自然"]
};
const remaining=t=>Object.keys(scales).find(k=>!t[k]);
function askRating(k){
  return screen(k?scales[k].join("|"):"您为什么这样觉得？");
}
function single() {
  let r = rec(),
    t = cur(),
    p = path(r);
  if(s.index>=9&&!s.rest12&&plan.trials.slice(0,9).some(x=>!get(x).interviewMissing))return box("组间休息",main("resume12","开始第二组"));
  let content = t.missing
    ? esc(t.missing)
    : row(
        btn("resmell", "重闻"),
        btn("show", odorOnly()?"确认空屏":"显示单图"),
        btn("begin", "开始口述"),
        t.begin&&!t.end?btn("first", t.first==null?"首次提及经历":"撤销首次标记 "+t.first+" 秒"):"",
        t.begin&&!t.end&&!odorOnly()?btn("fixMark","纠图 +1（"+(t.fixTimes||[]).length+"）"):"",
        t.begin&&!t.end&&t.fixTimes?.length?btn("fixUndo","撤销上次纠图"):"",
        btn("end", "结束口述"),
        "<b id=count></b>",
      ) +
      quote(
        "您现在想起了什么？",
      ) +
      "<p>读完开始计时，限时 90 秒。首次讲到任一具体亲身经历时标记，不提示经历编号，不追问。</p>" +
      area(p + "recall", "口述记录") +playClips(t,"recall")+
      (t.end?'<details class="onset"><summary>口述标记　'+(t.first==null?"未标记首次经历":"首次 "+t.first+" 秒")+(odorOnly()?"":"　纠图 "+(t.fixTimes||[]).length+" 次")+'</summary>'+
        (t.clips?.recall||[]).flatMap(c=>c.segments||[]).map(z=>"<p>"+Number(z.start)+" 秒　"+esc(z.text)+"</p>").join("")+
        (t.fixTimes?.length?"<p>纠图时点　"+t.fixTimes.join("、")+" 秒</p>":"")+
        (t.clips?.recall?.length?row(btn("heard","记录回放位置为首次经历"),btn("noneHeard","未提及"),btn("clearHeard","撤销核听"))+
        "<p>"+(t.onset!=null?"已核听 "+t.onset+" 秒":t.noEvent?"未提及":"")+"</p>":"")+"</details>":"")+
      (s.audio ? field(p + "record", "外部录音编号") : "") +
      (t.end && !odorOnly()
        ? '<div id="ratings">'+row(...Object.keys(scales).map((k,i)=>btn("ask:"+k,["搭配","熟悉","自然"][i]+"　"+(t[k]||"待评"),k===(t.activeScale||remaining(t))?"selected":""))) +
            ((k)=>k?quote(scales[k][0]+"请您打 1 到 5 分，1 分表示"+scales[k][1]+"，3 分表示一般，5 分表示"+scales[k][2]+"。")+
            row(...["1","2","3","4","5","无法判断"].map(x=>btn("rate:"+k+":"+x,x,t[k]===x?"selected":""))):
            quote("您为什么这样觉得？"))(t.activeScale||remaining(t)) +
            area(p+"why","评分理由")+"</div>"
        : "");
  return box(
    "回忆测试 " + (availableTests().indexOf(r)+1) + " / "+availableTests().length+"　" + scentLabel(r),
    content +
      "<div class=end>" +
      main("next", "保存并继续") +
      (t.missing ? "" : btn("interrupt", "因故中断本次")) +
      "</div>",
  );
}
function options() {
  const a=plan.trials.filter(r=>ready(get(r),r)&&!get(r).missing&&!get(r).skipped).sort((x,y)=>plan.priority.indexOf(x.code)-plan.priority.indexOf(y.code));
  if(a.length>1){
    let best=[],max=-1;
    for(const x of a)for(const y of a)if(x!==y){
      const score=2*(get(x).relation!==get(y).relation)+(x.code!==y.code);
      if(score>max){best=[x,y];max=score}
    }
    return [...best,...a.filter(r=>!best.includes(r))];
  }
  return a;
}
function needReason(){
  return s.pairs.length<2;
}
function pairs() {
  let r = plan.trials.find((x) => x.key === s.pairs[s.index]);
  let list = box(
    "共创顺序",
    "<p>共创图对</p>" +
      (plan.trials.filter(r=>s.pairs.includes(r.key)).sort((a,b)=>s.pairs.indexOf(a.key)-s.pairs.indexOf(b.key)).map(label12)
        .join(" → ") || "无") +
      field("reason", (needReason()?"【必填】":"")+"替换、跳过或不足两对的原因"),
  );
  if (!r)
    return (
      list +
      box("共创评价", "已完成 "+s.pairs.filter(k=>get({key:k}).answer).length+" / 2 对") +
      feedback()
    );
  let t = get(r),
    p = path(r);
  return (
    list +
    box(
      "双图 " + (s.index + 1) + " / 2　" + label12(r),
      "<small>先用参与者的原话提示这段经历，再展示双图。</small>"+quote("您刚才说过：“"+esc(t.story||"〔复述原话〕")+"”请您看看这两张图。")+main("pair", "展示双图") +
        quote(
          "哪一张更符合您的经历？",
        ) +
        pick(p + "answer", "回答　", [
          "左",
          "右",
          "同样符合",
          "同样不符合",
          "无法判断",
        ]) +
        quote("您根据什么判断？哪些地方想保留或改变？")+area(p + "pairReason", "判断理由与调整意见") +
        area(p + "newClue", "看图后新增的线索") +
        row(main("pairNext", "保存并收起图像"), btn("skipPair", "跳过此对")),
    )
  );
}
function verifyChoices(){
 const names=s.presented.map((n,i)=>s.accepted[n]?["完整","中间","最短"][i]:"").filter(Boolean);
 const key=plan.trials.flatMap(r=>get(r).clues.filter(c=>c.essential&&c.yes&&c.key&&c.visible).map(c=>c.quote));
 return quote((names.length?"您能接受的是"+names.join("、")+"方案":"您觉得这三种问法都不合适")+"，一定要记下的是"+esc(s.essential||key.join("、")||"〔复述本人回答〕")+"。我记得对吗？")
}
function feedback() {
  let sets = Array.from({ length: 64 }, (_, n) => {
    let total = 0,
      kept = 0,
      sec = 0;
    for (let r of plan.trials) {
      let t = get(r),
        include = (q) => n & (1 << Object.keys(questions).indexOf(q));
      if (!t.interviewMissing) {
        t.qs.forEach((u, i) => {
          if (include(r.questions[i])) sec += Number(u.sec) || 0;
        });
        for (let c of t.clues)
          if (c.yes && c.key && c.visible) {
            total++;
            if (c.source === "自由" || include(c.source)) kept++;
          }
      }
    }
    return { total, kept, sec, n };
  }).sort((a, b) => a.sec - b.sec || b.kept - a.kept);
  s.choices = sets.map((z) => ({
    ...z,
    topics:
      Object.keys(questions)
        .filter((q, i) => z.n & (1 << i))
        .join("、") || "自由",
  }));
  const full=sets.find(x=>x.n===63),short=sets.find(x=>!x.n);
  const mid=sets.filter(x=>x.n&&x.n!==63).sort((a,b)=>Math.abs(a.sec-full.sec/2)-Math.abs(b.sec-full.sec/2)||b.kept-a.kept)[0];
  s.accepted??={};
  const displayed=[full,mid,short];
  s.presented=full.total?displayed.map(x=>x.n):[];
  return box(
    "访谈取舍",
    (full.total?quote("刚才您闻了九种气味，讲了自己的经历。我们来看看，少问几道题会省多少时间，又会漏掉哪些您在意的内容。"):"") +
      (full.total?displayed.map((z,j)=>{
        const omit=plan.trials.flatMap(r=>get(r).interviewMissing?[]:get(r).clues.filter(c=>c.yes&&c.key&&c.visible&&c.source!=="自由"&&!(z.n & (1<<catNames.indexOf(c.source)))).map(c=>c.quote));
        return '<div class="card">'+check("accepted."+z.n,["完整","中间","最短"][j]+"　"+z.sec.toFixed(1)+" 秒　保留 "+z.kept+" / "+z.total+"　可接受")+
        quote((!z.n?"这一种从您自由讲述的内容里":z.sec>0?"这一种大约要多问"+(z.sec<1?"不到一":Math.round(z.sec))+"秒，":"这一种按您刚才的讲述，")+"能记下"+z.total+"条里的"+z.kept+"条。"+(omit.length?esc(omit.join("、"))+"就没记下来。":"")+"您能接受这种问法吗？")+'</div>';
      }).join(""):"<p>无关键线索，跳过方案选择。</p>")+
      (full.total?quote("如果下次再闻这些气味，您最愿意用哪一种问法？为什么？")+pick("preferred","首选方案",["完整","中间","最短","均不接受","无偏好"])+area("preferenceReason","选择理由")+quote("刚才提到的这些内容里，哪些一定要记下来？少了它，您觉得会有什么影响？")+
      row(
        field("coverage", "最低接受覆盖率 %"),
        field("essential", "不能遗漏的内容"),
      ) +
      '<details><summary>勾选本人指定不能遗漏的线索</summary>'+plan.trials.map(r=>get(r).clues.map((c,i)=>c.yes&&c.key&&c.visible?check(path(r)+"clues."+i+".essential",esc(label12(r)+"　"+c.quote)):"").join("")).join("")+'</details>'+
      quote("刚才哪些问题让您觉得费力，或者问得有点重复？您希望怎么问？")+area("feedback", "访谈负担与建议") + '<div id="verifyChoices">'+verifyChoices()+'</div>':"") +
      check("verified", "已核对测试、缺失及资料使用意愿") +
      main("finish", "结束并归档"),
  );
}
function archive() {
  return box(
    s.stop ? "场次已中止" : "场次已归档",
    "<p>" +
      pid +
      "　完成回忆 " +
      plan.trials.filter((r) => get(r).done && !get(r).missing).length +
       " 次　共创 " +
      s.pairs.filter((k) => s.items[k].answer).length +
      ' 对</p><a href="/export/' +
      pid +
      '">下载记录、盲评材料和图像 ZIP</a>',
  );
}
function tick() {
  if($("progress")){
    const tasks=plan.trials.filter(r=>r.condition==="个性化"&&s.allow&&get(r).locked&&get(r).prompt);
    const count=v=>tasks.filter(r=>!ready(get(r),r)&&status(jobs[r.key])===v).length;
    $("progress").textContent=tasks.filter(r=>ready(get(r),r)).length+"/"+tasks.length+" 已通过　"+count("生成中")+" 生成中　"+count("待质检")+" 待质检"+(count("失败")?"　"+count("失败")+" 失败":"");
  }
  if (!s) return;
  if ($("clock"))
    $("clock").textContent = s.start
      ? "场次 " + Math.floor(((s.finish || now()) - s.start) / 60000) + " 分钟"
      : "";
  const t = cur();
  if ($("free"))
    $("free").textContent =
      (t.free ?? (t.freeStart ? elapsed(t.freeStart) : 0)) + " 秒";
  if ($("count")) {
    $("count").textContent = t.end
      ? "已结束"
      : t.begin
        ? Math.max(0, 90 - elapsed(t.begin)) + " 秒"
        : t.show
          ? "提示就绪"
          : t.sniff
            ? "已重闻"
            : "未开始";
    if (t.begin && !t.end && now() - t.begin >= 90000 && !working)
      dispatch("end");
  }
}
async function skipEmpty12(){
 while(s.index<18&&cur().interviewMissing){cur().done=true;s.index++}
 if(s.index===18){s.pairs=options().slice(0,2).map(r=>r.key);await advance(4,"请休息片刻")}
}
async function advance(phase, text = "请稍候") {
  s.phase = phase;sync12();
  s.index = 0;
  cfg.sessions[pid] = phase;
  await save();
  await screen(text);
}
async function action(name, i, value) {
  let r = rec(),
    t = cur();
  if (["show", "pair", "resmell", "odor"].includes(name))
    requireOk(
      (await api("/api/info")).connectedDisplays > 0,
      "请先打开并连接展示端",
    );
  const refreshJobs = async () => {
    jobs = await api("/jobs/" + pid);
  };
  if(name==="state"){
    requireOk(!t.qs.some(q=>q.started),"请先结束计时");
    const q=r.questions[i],u=t.qs[i];
    requireOk(!u.status||u.byRule,"该题已有回答");
    const states=t.states??={},cycle=["未提及","已说清","待澄清","拒答"];
    states[q]=cycle[(cycle.indexOf(states[q]||"未提及")+1)%4];
    delete u.status;delete u.byRule;
    const origin=t.qs.map((x,j)=>[x.seq||0,r.questions[j]]).sort((x,y)=>y[0]-x[0])[0];
    trace(t,r,"状态",q,origin[0]?origin[1]:"自由");
    if(!s.adapt&&["已说清","拒答"].includes(states[q])){u.status=states[q]==="拒答"?"拒答":"自发覆盖";u.byRule=true}
    if(s.adapt&&step===1)stepAuto(t,r);
    return;
  }
  if(name==="candidate"){
    requireOk(cfg.candidates[r.code].includes(i)&&!t.locked,"无效候选");
    if(base12(r)===i)return;
    if(base12(r)===r.code){
      requireOk(t.clues.filter(c=>c.yes&&c.key&&c.visible).every(c=>c.rel),"请先判定原图关系");
      t.naturalRelation=rel12(t);
    }
    t.base=i;t.selected="";t.manual=false;
    for(const c of t.clues){delete c.rel;delete c.target;delete c.base;delete c.blocked}
    return;
  }
  if(name==="noSecond"){
    requireOk(r.event==="02"&&!t.story&&!t.freeStart,"已有讲述请按实际情况记录");
    t.missing="未提供第二段经历";t.smell ||= "不确定";name="lock";
  }
  if(name==="omit"){
    requireOk(t.missing?.trim(),"请填写跳过原因");
    if(!confirm("确认跳过本次？")) return false;
    name="lock";
  }
  if(name==="step"||name==="probe"||name==="forward"||name==="skip"){
    requireOk(!t.freeStart||t.free!=null,"请先结束自由讲述计时");
    requireOk(!t.qs.some(q=>q.started),"请先结束追问计时");
    if(name==="step"){
      step=+i;
      if(step===1){
        t.qs.forEach(q=>{if(s.adapt&&q.byRule){delete q.byRule;delete q.status}});
        trace(t,r,"开始追问");
        if(s.adapt)stepAuto(t,r)
      }
    }
    if(name==="probe") probe=+i;
    if(name==="forward"){
      requireOk(t.qs[probe].status,"请先选择本题状态");
      trace(t,r,"完成",r.questions[probe]);
      if(s.adapt)stepAuto(t,r);else if(probe+1<t.qs.length) probe++;else step=2;
    }
    if(name!=="skip") return;
  }
  if (name === "start") {
    s.practice=!!cfg.practice;s.adapt=!!(cfg.practice&&s.adapt);s.rule=s.adapt?incoming:null;s.consent="见纸质同意书";
    s.paper=true;
    s.start = now();
    await advance(1, "请放松，准备闻香");
  } else if (name === "stop") {
    let reason = prompt("中止原因（保留记录）");
    if (!reason) return;
    if(voice.active)await endVoice();
    s.stop = reason;
    s.finish = now();
    editing = false;
    await advance(5, "谢谢您的参与");
  } else if (name === "odor") {
    await screen("请闻一闻");
    return false;
  } else if (name === "free") {
    requireOk(!t.freeStart||t.free!=null,"正在计时"); t.freeStart = now();
    delete t.free;
  } else if (name === "freeEnd") {
    requireOk(t.freeStart && t.free==null, "请先开始计时");
    t.free = voiceSeconds(t.freeStart);
  } else if (name === "timer") {
    let u = t.qs[i];
    if (u.started) {
      u.sec = (+u.previousSec||0)+voiceSeconds(u.started);
      delete u.started;
    } else {
      trace(t,r,"提问",r.questions[i]);
      u.clarify=t.states?.[r.questions[i]]==="待澄清";
      u.previousSec=Number(u.sec)||0;u.started = now();
      u.seq ||= t.qs.filter((q) => q.seq).length + 1;
      u.status = "已追问";
    }
  } else if (name === "skip") {
    t.stopReason="主动结束";trace(t,r,"主动结束");step=2; for (let u of t.qs) if (!u.status) u.status = "未执行";
  } else if(name==="keyClue"){
    Object.assign(t.clues[i],{yes:true,key:true,visible:true});
    autoPick(t);
  } else if (name === "add" || name==="capture") {
    let raw=i==="free"?t.story:t.qs[i].quote;
    requireOk(raw?.trim(),"请先填写原话");
    if(name==="capture"){
      let q=t.qs[i];
      requireOk(q.status,"请记录追问状态");
      if(q.started){q.sec=(+q.previousSec||0)+voiceSeconds(q.started);delete q.started}
      trace(t,r,"完成",r.questions[i]);
      if(s.adapt)stepAuto(t,r);else if(probe+1<r.questions.length)probe++;else step=2;
    }
    let source = i === "free" ? "自由" : r.questions[i];
    t.clues.push({
      source,
      cat: source === "自由" ? "" : source,
      quote: value?.trim()||raw.trim(),
    });
  } else if (name === "del") {
    t.clues.splice(+i, 1);t.selected="";t.manual=false;autoPick(t);
  } else if (name === "confirmTime") {
    if(t.confirmStart && t.confirmSec==null) t.confirmSec=elapsed(t.confirmStart);
    else {t.confirmStart=now();delete t.confirmSec;}
  } else if (name === "lock") {
    requireOk(t.smell, "请记录可闻性");
    if (!t.missing) {
      requireOk(
        t.smell !== "不能" && t.story?.trim(),
        "请记录讲述或填写无法继续的原因",
      );
      requireOk(
        t.qs.every((u) => u.status && !u.started),
        "请结束计时，填写追问状态",
      );
      requireOk(
        t.clues.every((c) => c.quote && c.cat && c.source),
        "请补齐线索来源、类别和原话",
      );
      const key = t.clues.filter((c) => c.yes && c.key && c.visible);
      requireOk(
        key.every((c) => c.rel),
        "请判断关键线索与基准的关系",
      );
      t.relation =
        ["核心冲突", "缺少细节", "相容"].find((v) =>
          key.some((c) => c.rel === v),
        ) || "证据不足";
      let c = t.clues[t.selected];
      if (c) {
        requireOk(
          !c.blocked && key.includes(c) && c.rel===t.relation &&
            c.target?.trim() && (c.rel!=="相容"||c.focus) &&
            ["核心冲突", "缺少细节", "相容"].includes(c.rel),
          "选中的线索须经确认、可成像、影响辨认，并填写差异与修改目标",
        );
        t.prompt = t.draft =
          "以输入图为基准，" +
          (c.rel==="相容"?"局部提升已有线索的清晰度和对比度，保持原有内容、位置和大小，突出":c.rel === "核心冲突" ? "替换" : "补充") +
          c.cat +
          "：" +
          c.target +
          "。保持其余人物、物件、构图、年代、光线、画风和画幅不变，不添加文字。";
      } else
        requireOk(
          s.allow===false || t.manual || t.choiceReason?.trim() || !targetsFor(t).order.length,
          "请选择一项关键调整线索",
        );
    }
    if (t.freeStart && t.free == null) fail("请先结束自由讲述计时");
    if (
      t.qs.some(
        (q) =>
          q.status === "已追问" &&
          (!String(q.sec ?? "").trim() ||
            !Number.isFinite(Number(q.sec)) ||
            Number(q.sec) < 0),
      )
    )
      fail("请为实际追问填写有效秒数");
    if (t.confirmStart && t.confirmSec==null) t.confirmSec = elapsed(t.confirmStart);
    if (t.missing) {
      delete t.draft;
      delete t.prompt;
    }
    if(t.prompt && s.paper && s.allow==null){
      s.allow=confirm("请核对纸质同意书。已授权图像处理，点击“确定”进入制图；否则取消，本场采用基准图。");
    }
    t.base ||= r.code;
    t.lockedRelation=t.missing?"证据不足":t.relation;
    if(t.base===r.code)t.naturalRelation=t.lockedRelation;
    t.lockedAt=now();
    t.lockedTarget=t.clues[t.selected]?{id:Number(t.selected)+1,category:t.clues[t.selected].cat,operation:targetsFor(t).list[+t.selected].op}:null;
    t.decision=targetsFor(t);t.stopReason ||= t.missing?"中断":"流程完成";trace(t,r,t.stopReason);
    t.interviewMissing=t.missing||"";step=probe=0; t.locked = true;
    slot = s.index;
    if (s.index === plan.trials.length-1) {
      await save(); Object.assign(s,await api("/allocate",{}));
      s.waitStart = now();
      await advance(2, "请休息片刻");
    } else {
      s.index++;
      await screen("请休息片刻");
    }
    if(s.phase===1 && rec().event==="02")cur().smell=t.smell;
    if(s.phase===2)slot=plan.trials.findIndex(x=>x.condition==="个性化"&&get(x).prompt&&!ready(get(x),x));
    if(slot>=0 && s.allow===true && (s.phase===2||t.prompt))editing=true;
  } else if (name === "open" || name==="batch") {
    await refreshJobs();
    const target=name==="open"?+i:nextQC();
    requireOk(target>=0,"暂无待质检图");
    enterQC(target);
  } else if (name === "close") {
    editing = false;
  } else if (name === "copy") {
    await navigator.clipboard.writeText(get(plan.trials[slot]).draft);
    return false;
  } else if (["approve", "reject", "generate", "upload"].includes(name)) {
    r = plan.trials[slot];
    t = get(r);
    if (name === "approve") {
      requireOk(
        t.draft === jobs[r.key]?.prompt,
        "指令已改动，请重新制图或恢复原指令",
      );
      requireOk(
        t.qc?.trim() && $("candidate")?.naturalWidth,
        "请填写质检人并核对调整图",
      );
      t.passFile=jobs[r.key].file;
      t.fallback="";s.reviewer=t.qc;
      await refreshJobs();
      const next=nextQC();
      if(s.phase===2 && next>=0)enterQC(next);else editing=false;
    } else if (name === "reject") {
      requireOk(t.note,"请选择退回原因");
      delete t.passFile;
      t.retryEdit=true;
      t.fallback=[t.note,t.noteExtra].filter(Boolean).join("，");
      (t.rejections??={})[jobs[r.key].file]=t.fallback;
      t.draft=jobs[r.key].prompt;
    } else {
      requireOk(s.allow, "尚未授权图像处理");
      if (
        name === "generate" &&
        !confirm(
          "向 " +
            cfg.host +
            " 发送基准图和当前编辑指令？请确认指令已去标识化。",
        )
      )
        return false;
      t.prompt = t.draft;
      delete t.passFile;
      await save();
      await api("/generate", { key: r.key, upload: value });
      t.retryEdit=false;t.note="";t.noteExtra="";
      await refreshJobs();
      editing = false;
    }
  } else if (name === "test") {
    await refreshJobs();
    for (let x of plan.trials) {
      let v = get(x);
      requireOk(
        status(jobs[x.key]) !== "生成中" || elapsed(s.waitStart) >= 900,
        "请等待生成完成，超过 15 分钟可注明原因回退",
      );
      requireOk(
        x.condition!=="个性化" || !s.allow || !v.prompt || ready(v, x) || v.fallback?.trim(),
        scentLabel(x) + " 请填写未出图原因",
      );
    }
    if (!confirm("锁定全部版本？此后不能重新制图。")) return false;
    for (let x of plan.trials) {
      let v = get(x);
      v.version = v.missing
        ? "缺失"
        : x.condition==="仅闻香" ? "仅闻香" : x.condition === "个性化" && ready(v, x)
          ? "个性化"
          : "基准";
      if (x.condition === "个性化" && v.version === "基准" && !v.fallback)
        v.fallback = s.allow ? v.relation : "未授权图像处理";
    }
      for(const x of plan.trials){
        const u=get(x);
        u.versionAt=now();
        if(x.condition!=="个性化"||u.version!=="基准")u.fallback="";
        else if(!u.prompt)u.fallback=s.allow===false?"未授权图像处理":u.choiceReason||(u.lockedRelation==="相容"?"本人未指定突出目标":"无可调项（"+u.relation+"）");
      }
    s.wait = elapsed(s.waitStart);
    await advance(3);await skipEmpty12();
  } else if(name==="resume12"){s.rest12=now();
  } else if (name === "resmell") {
    requireOk(!t.begin && !t.show, "本次已呈现");
    t.sniff = now();
    await screen("请再次闻一闻");
  } else if (name === "show") {
    requireOk(t.sniff && !t.end && !t.begin, "请先重闻，已结束的测试不可重放");
    const stamp = await screen("请稍候", r.key);
    t.show = t.show || stamp;
    t.presented={version:t.version,file:odorOnly()?"":t.version==="个性化"?t.passFile:base12(r)+".png",confirmed:t.show,condition:r.condition,relation:t.lockedRelation||t.relation};
  } else if (name === "begin") {
    requireOk(t.show && !t.begin, "请先确认提示就绪，计时不可重复开始");
    t.recallMode="开放回忆";t.begin = now();
  } else if (name === "first") {
    requireOk(t.begin && !t.end, "请先开始口述");
    if(t.first!=null)delete t.first;
    else if(now()-t.begin<=90000)t.first=Math.max(0,now()-t.begin)/1000;
  } else if(name==="fixMark"||name==="fixUndo"){
    requireOk(t.begin&&!t.end&&!odorOnly(),"请在看图口述时标记");
    const times=t.fixTimes??=[];
    if(name==="fixUndo")times.pop();
    else if(now()-t.begin<=90000)times.push(Math.max(0,now()-t.begin)/1000);
  } else if (name === "end") {
    requireOk(t.begin && !t.end, "请先开始口述");
    t.end = Math.min(voice.stopAt||now(),t.begin+90000);
    await (odorOnly()?screen("请休息片刻"):askRating(remaining(t)));
  } else if(name==="ask"){
    requireOk(!odorOnly() && t.end && scales[i],"本次不评分");await askRating(i);t.activeScale=i;
  } else if (name === "rate") {
    requireOk(!odorOnly() && t.end && scales[i],"本次不评分");t[i] = value;
    delete t.activeScale;
    await askRating(remaining(t));
  } else if (name === "interrupt") {
    let reason = prompt("中断原因");
    if (!reason) return false;
    if(voice.active)await endVoice();
    t.missing = reason;
    await screen("请休息片刻");
  } else if (name === "next") {
    requireOk(
      t.missing ||
        (t.end && (odorOnly() || (t.match && t.familiar && t.natural)) && t.recall?.trim()),
      odorOnly()?"请完成口述记录":"请完成口述记录和三项评分",
    );
    t.done = true;
    if (s.index === plan.trials.length-1) {
      s.pairs = options()
        .slice(0, 2)
        .map((x) => x.key);
      await advance(4, "请休息片刻");
    } else {
      s.index++;
      await skipEmpty12();await screen("请休息片刻");
    }
  } else if (name === "pair") {
    let k = s.pairs[s.index];
    await screen("请稍候", k, true);
    s.items[k].side12=plan.pairSides[s.index];
    s.items[k].pairShown = now();
  } else if (name === "pairNext" || name === "skipPair") {
    let k = s.pairs[s.index],
      u = s.items[k],
      x = plan.trials.find((r) => r.key === k);
    if (name === "skipPair") {
      let why = prompt("跳过原因");
      if (!why) return false;
      s.reason = (s.reason || "") + " " + x.code + why;
      u.skipped = true;
      delete u.answer;
      s.pairs.splice(s.index, 1);
      let next = options().find(
        (r) => !get(r).skipped && !s.pairs.includes(r.key),
      );
      if (next) s.pairs.splice(s.index,0,next.key);
    } else {
      requireOk(u.pairShown && u.answer, "请展示两图并记录回答");
      u.decoded = ["左", "右"].includes(u.answer)
        ? plan.pairSides[s.index] === u.answer
          ? "调整图"
          : "基准图"
        : u.answer;
      s.index++;
    }
    await screen("请休息片刻");
  } else if (name === "finish") {
    if(needReason()&&!s.reason?.trim()){
      document.querySelector('[data-field="reason"]').focus();
      fail("请记录替换或不足两对的原因");
    }
    requireOk(!s.coverage||Number.isFinite(+s.coverage)&&+s.coverage>=0&&+s.coverage<=100,"覆盖率应为 0 到 100");
    requireOk(s.verified, "请确认资料核验");
    s.finish = now();
    await advance(5, "谢谢您的参与");
  }
}
const voice={enabled:false,active:false,stopAt:0};
const voiceSeconds=t=>Math.max(0,Math.round((voice.stopAt||now())-t)/1000);
function playClips(t,part){
  const clips=t.clips?.[part]||[];
  if(!clips.length)return "";
  return clips.map(c=>'<div class="row clip"><audio controls preload="none" src="/recordings/'+encodeURIComponent(c.file)+'"></audio><small>'+esc(c.warning||"转写草稿，请核对")+'</small></div>').join("");
}
async function beginVoice(part){
  const ctx=new AudioContext({sampleRate:16000});
  let stream;
  try{
    await ctx.resume();
    stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,noiseSuppression:true,echoCancellation:true}});
    const input=ctx.createMediaStreamSource(stream),node=ctx.createScriptProcessor(2048,1,1);
    const chunks=[];
    node.onaudioprocess=e=>{
      const x=e.inputBuffer.getChannelData(0);
      chunks.push(Int16Array.from(x,a=>Math.max(-32768,Math.min(32767,Math.round(a*32768)))));
    };
    input.connect(node);node.connect(ctx.destination);
    Object.assign(voice,{active:true,part,node,input,stream,ctx,chunks});
  }catch(e){
    stream?.getTracks().forEach(t=>t.stop());await ctx.close();voice.enabled=false;
    fail("未能使用 Mac 麦克风。请检查浏览器权限，再点录音转写或改用手记。");
  }
}
async function endVoice(){
  voice.stopAt=now();
  const {part,stream,node,input,ctx,chunks}=voice;
  const t=cur(),key=rec().key;
  voice.active=false;node.disconnect();input.disconnect();stream.getTracks().forEach(x=>x.stop());
  ctx.close();node.onaudioprocess=null;
  $("msg").textContent="正在本机转写…";
  try{
    if(part==="recall")await screen("请稍候").catch(()=>{});
    const blob=new Blob(chunks,{type:"application/octet-stream"});voice.chunks=[];
    if(!blob.size)throw Error("录音过短，请手动补录");
    const response=await fetch("/speech/"+key+"/"+part,{method:"POST",headers:{"X-Joint":"1"},body:blob});
    const clip=await response.json();
    if(!response.ok)throw Error(clip.error||"转写失败，请手动补录");
    ((t.clips??={})[part]??=[]).push(clip);
    if(part==="story")t.initialRecord=clip.file;
    if(part==="recall")t.record=clip.file;
    const obj=part[0]==="q"?t.qs[+part.slice(1)]:t,field=obj===t?part:"quote";
    if(clip.text)obj[field]=[obj[field],clip.text].filter(Boolean).join("\n");
    $("msg").textContent=clip.warning||"";
  }catch(e){err(e)}
}

async function dispatch(id, data) {
  if (working) return;
  working = true;
  $("msg").textContent = "";
  try {
    const [a, i, v] = id.split(":");
    if(["heard","noneHeard","clearHeard"].includes(a)){
      const t=cur(),el=document.querySelector("#app audio");
      requireOk(t.end&&el,"请先回听口述");
      if(a==="heard"){
        requireOk(el.readyState>0&&el.played.length>0,"请播放录音并定位到首次提及经历的起点");
        el.pause();t.onset=Math.min((t.end-t.begin)/1000,Math.round(el.currentTime*1000)/1000);
      }else delete t.onset;
      t.noEvent=a==="noneHeard";await save();
      document.querySelector("#app details.onset").querySelector("p:last-child").textContent=t.onset!=null?"已核听 "+t.onset+" 秒":t.noEvent?"未提及":"待核听";
      return;
    }
    if(a==="mic"){
      requireOk(!voice.active,"请先结束当前录音");
      if(!voice.enabled){
        requireOk(cfg.localASR,"当前服务未加载本机转写模块，请使用新版启动演练");
        if(!confirm("请核对本人书面录音授权。本场讲述、追问和回忆将随计时录音，音频保存在本机。"))return;
        const stream=await navigator.mediaDevices.getUserMedia({audio:true});
        stream.getTracks().forEach(t=>t.stop());
        s.micPermit=true;voice.enabled=true;
      }else{voice.enabled=false;s.micPermit=false}
      await save();render();return;
    }
    const finishing=voice.active && ((a==="freeEnd"&&voice.part==="story")||(a==="end"&&voice.part==="recall")||(["timer","capture"].includes(a)&&voice.part==="q"+i));
    if(voice.active && !finishing && !["stop","interrupt","first","fixMark","fixUndo"].includes(a))fail("请先结束当前录音");
    if(finishing){
      await endVoice();
      if(a==="capture" && !cur().qs[i].quote?.trim()){
        await action("timer",i);await save();render();err("请回听并补录原话");return;
      }
    }
    if(voice.enabled && !finishing && ((a==="free"&&(!cur().freeStart||cur().free!=null))||(a==="begin"&&cur().show&&!cur().begin)||(a==="timer"&&!cur().qs[i].started))){
      await beginVoice(a==="free"?"story":a==="begin"?"recall":"q"+i);
    }
    if ((await action(a, i, data || v)) === false) return;
    await save();
    const expanded=document.querySelector(".tasks")?.open;
    if (editing) $("app").innerHTML = editor(plan.trials[slot]);
    else render();
    if(expanded && a!=="lock" && document.querySelector(".tasks")) document.querySelector(".tasks").open=true;
    if(a==="add"||a==="keyClue")document.querySelectorAll(".clue")[a==="add"?cur().clues.length-1:+i]?.scrollIntoView({block:"center"});
    else if(["end","rate","ask"].includes(a)) $("ratings")?.scrollIntoView({block:"center"});
    else if (
      ![
        "timer",
        "probe",
        "add",
        "del",
        "rate",
        "free",
        "freeEnd",
        "confirmTime",
        "first","fixMark","fixUndo",
        "begin",
        "end",
      ].includes(a)
    )
      scrollTo(0, 0);
  } catch (e) {
    err(e);
  } finally {
    voice.stopAt=0;working = false;
  }
}
$("app").onclick = (e) => {
  const id=e.target.dataset.act;
  if(id?.startsWith("capture:")){
    const node=e.target.closest(".card").querySelector('[data-field$=".quote"]');
    return dispatch(id,node.value.slice(node.selectionStart,node.selectionEnd));
  }
  if(id)dispatch(id);
};
$("app").oninput = (e) => {
  let p = e.target.dataset.field;
  if (!p) return;
  if (s.start) $("save").textContent = "保存中…";
  let [o, k] = obj(p);
  o[k] = e.target.type==="radio" ? e.target.value==="yes" : e.target.type === "checkbox" ? e.target.checked : e.target.value;
  if(s.phase===1 && !editing && p.includes(".clues.")){
    if(k==="rel")e.target.closest(".clue").querySelector(".target").hidden=!["核心冲突","缺少细节","相容"].includes(o.rel);
    if(k==="rel"){
      o.focus=false;o.target="";
      const box=e.target.closest(".clue");
      box.querySelector(".focusOption").hidden=o.rel!=="相容";
      box.querySelector(".focusOption input").checked=false;
      box.querySelector('[data-field$=".target"]').value="";
    }
    if(["focus","yes","key","visible","rel","rank","cat","blocked"].includes(k))autoPick(cur());
  }
  if(p.startsWith("accepted.")){
    const v=s.choices.filter(x=>s.presented.includes(x.n)&&s.accepted[x.n]&&x.total).map(x=>x.kept*100/x.total);
    s.coverage=v.length?String(+Math.min(...v).toFixed(4)):"";
    document.querySelector('[data-field="coverage"]').value=s.coverage;
  }
  if($("verifyChoices")&&(p.startsWith("accepted.")||k==="essential"))$("verifyChoices").innerHTML=verifyChoices();
  if(k==="selected")cur().manual=true;
  if(k==="adapt")e.target.closest("details").querySelector("summary").textContent="追问方式　"+(s.adapt?"自适应演练":"完整采集");
  clearTimeout(delay);
  delay = setTimeout(() => save().catch(err), 300);
};
$("app").onchange = async (e) => {
  if(e.target.id==="ruleFile"){
    incoming=null;
    try{
      const data=JSON.parse(await e.target.files[0].text());
      requireOk(data.schema==="S2.1"&&Array.isArray(data.topics)&&data.topics.every(x=>catNames.includes(x))&&Number.isInteger(data.limit)&&data.limit>=0&&data.limit<=data.topics.length&&Object.values(data.scores||{}).every(x=>Array.isArray(x)&&x.length===2&&x.every(Number.isFinite)),"规则格式错误");
      incoming={topics:data.topics,limit:data.limit,scores:data.scores,mode:data.mode,version:String(data.version||"候选"),prefs:data.validated===true?data.prefs:{}};
      $("ruleName").textContent="已导入 "+incoming.version+"　最多 "+data.limit+" 题";
    }catch(e){$("ruleName").textContent="导入失败，使用默认规则";err(e)}
    return;
  }
  if (e.target.id === "upload" && e.target.files[0]) {
    let file = e.target.files[0];
    if (file.size > 20000000) return err("文件超过 20 MB");
    let reader = new FileReader();
    reader.onload = () => dispatch("upload", reader.result.split(",")[1]);
    reader.readAsDataURL(file);
  }
};
$("blank").onclick = () => screen("请休息片刻").catch(err);
function connectScreen(){document.getElementById('control').scrollIntoView({behavior:'smooth'})}
$('connect').onclick=connectScreen;
async function poll() {
  info = await api("/api/info");
  $("net").textContent =
    "展示端 " +
    info.connectedDisplays +
    " 台" +
    (cfg.practice ? "　演练模式" : "　正式模式");
  if (!s || s.phase > 2 || !s.phase || working) return;
  let id = pid,
    j = await api("/jobs/" + id);
  if (id !== pid || working) return;
  if (editing) {
    let r = plan.trials[slot],
      k = r.key;
    if (status(jobs[k]) !== status(j[k])) {
      $("app").innerHTML = "";
      jobs = j;
      $("app").innerHTML = editor(r);
    }
  }
  jobs = j;
  if($("quickQC") && !$("quickQC").children.length && nextQC()>=0)$("quickQC").innerHTML=main("batch","开始连续质检");
  plan.trials.forEach((r, i) => {
    if ($("job" + i))
      $("job" + i).textContent = get(r).retryEdit?"已退回":ready(get(r), r)
        ? "已通过"
        : s.allow && get(r).prompt
          ? jobLabel(j[r.key])
          : "沿用基准";
  });
}
window.onbeforeunload = (e) => {
  if (voice.active||working||$("save")?.textContent === "保存中…") {
    e.preventDefault();
    e.returnValue = "";
  }
};
(async () => {
  cfg = await api("/plan");
  if(!cfg.nineABC){$("msg").textContent="请重新启动原型以加载开放回忆测试和编码表。";return;}
  if(!cfg.s2rules)$("msg").textContent="请重新启动原型以启用决策记录导出。";
  await poll();
  await load(localStorage.getItem("lastSeatABC9N9") || "S01");
  setInterval(tick, 300);
  setInterval(
    () => poll().catch(() => ($("net").textContent = "服务断开")),
    1800,
  );
})().catch(err);
