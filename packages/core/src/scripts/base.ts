/** The pattern cursor effect: a pattern layer follows the pointer (not touch) over its site. */
export const BASE_SOURCE = `document.querySelectorAll("[data-s-pattern]").forEach(function(el){var host=el.closest(".s-site");if(!host)return;host.addEventListener("pointermove",function(e){if(e.pointerType==="touch")return;var r=el.getBoundingClientRect();el.style.setProperty("--mx",e.clientX-r.left+"px");el.style.setProperty("--my",e.clientY-r.top+"px")})})`

/** Added only when the page has a popover marked open: popovers cannot start open without script. */
export const OPEN_SOURCE = `;document.querySelectorAll("[popover][data-s-open]").forEach(function(e){if(e.showPopover)e.showPopover()})`

/** Added only when the page has a hidden email address (a link with data-u and data-d): the words `name [at] site` become the address as the page loads, and the first touch joins it into the link. `navHost.ts` finds this text by its first letters. */
export const EMAIL_SOURCE = `;["pointerdown","focusin","keydown","click"].map((t,i)=>{var join=a=>{var x=a.dataset,m=x.u+"@"+x.d,w=document.createTreeWalker(a,4),n;for(;n=w.nextNode();)if(n.data==x.u+" [at] "+x.d)n.data=m;return m};document.addEventListener(t,e=>{var a=e.target.closest&&e.target.closest("[data-u]");if(a&&a.getAttribute("href")=="#")a.href="mailto:"+join(a)},1);i||document.querySelectorAll("[data-u]").forEach(join)})`

/**
 * Added only when the page has a container with `keys` (`data-keys`): delegated listeners on the document, put there once (a swap runs this text again, and one from a page with a hidden address hides `document.addEventListener`, so they are added through the prototype). The arrow keys, Home and End move focus between the buttons and links of the container that holds the focused one, and from the button that opened an open popover into the container inside it.
 * WebKit focuses no clicked button, so after a mouse the focus is on the body (or on a `main` or dialog around it): ArrowDown and ArrowUp then go into the innermost open auto popover, the one no other open one is inside of or opened from. A manual one, which may stay open beside a text, takes no key then.
 * On an item that opens a layer with `keys`, the side arrow of the text's direction opens it and goes to its first item; in a layer opened from another open one the opposite arrow closes it and goes back to its opener. In a container laid out as a row, where the side arrows move between the items, ArrowDown enters.
 * In a menu opened from a bar (a row with `keys` that is in no layer) a side arrow with nothing else to do closes the menu and opens the one of the next button. Tab leaves a menu: every layer that holds nothing but its items closes, and the focus goes on from the button that opened the outermost.
 * In an open layer the pointer, when it moves (not when the page moves under it: the same place on the screen), focuses the item it is on, so the focused and the hovered row are one; never from a field, and never by touch.
 * A browser gives the focus back only for the outermost popover: after an Escape that closed one and lost the focus, the opener that was pressed gets it (`_K` on the popover, until it closes), else the first that can take it, and the page does not scroll to it. It moves focus and nothing else.
 */
export const KEYS_SOURCE = `;document._k||(document._k=1,(function(){
var d=document,q=':not([popovertargetaction=hide])',SHOWN=":popover-open",ITEM="a[href]:not([data-embed]),button",
on=(n,g)=>EventTarget.prototype.addEventListener.call(d,n,g,n!="keydown"),
by=x=>"[popovertarget="+JSON.stringify(x.id)+"]"+q,
keysIn=f=>f.hasAttribute("data-keys")?f:f.querySelector("[data-keys]"),
fit=x=>!x.disabled&&x.getAttribute("aria-disabled")!="true"&&x.getAttribute("role")!="tab"&&(x.checkVisibility?x.checkVisibility({visibilityProperty:1}):x.getClientRects().length),
items=(c,t)=>[...c.querySelectorAll(ITEM)].filter(x=>x.closest("[data-keys]")==c&&(x==t||fit(x))),at;
on("click",e=>{var b=e.target.closest&&e.target.closest("[popovertarget]"+q),f=b&&d.getElementById(b.getAttribute("popovertarget"));if(f)f._K=b});
on("toggle",e=>{if(e.newState=="closed")delete e.target._K});
on("pointermove",e=>{
var x=e.target,a=d.activeElement,h=e.screenX+" "+e.screenY,c,f;
if(h==at)return;
at=h;
if(e.pointerType=="touch"||e.buttons||!x.closest||!(x=x.closest(ITEM))||x==a||!fit(x)||!(c=x.closest("[data-keys]"))||!(f=x.closest("[popover]"))||!f.contains(c)||!f.matches(SHOWN)||a&&!a.matches("body,main,dialog,"+ITEM))return;
x.focus({preventScroll:true,focusVisible:false})
});
on("keydown",e=>{
var t=e.target,k=e.key,v=/^Arrow(Up|Down)$/.test(k),z=k=="Escape",o,c,a,i,m,f,u,s,w,r;
if(k=="Tab"&&!e.defaultPrevented&&t.matches&&t.matches(ITEM)&&t.closest("[popover] [data-keys],[data-keys][popover]")&&!((f=t.matches(q)&&d.getElementById(t.getAttribute("popovertarget")||""))&&f.matches(SHOWN))){
for(;(f=(u||t).closest("[popover]"))&&f.matches(SHOWN)&&keysIn(f)&&[...f.querySelectorAll("a[href],button,input,select,textarea,details,[tabindex]")].every(x=>x.closest("[data-keys],[popover]")!=f||x.closest("[data-keys]")==f)&&(m=f._K||d.querySelector(by(f)));o=f)u=m;
if(o){o.hidePopover();u.focus({preventScroll:true})}
return
}
if(e.defaultPrevented||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||!z&&!v&&!/^(Arrow(Left|Right)|Home|End)$/.test(k)||!t.matches)return;
if(!z&&t.matches(ITEM)){
if(t.getAttribute("role")=="tab")return;
c=t.closest("[data-keys]");
f=t.matches(q)&&d.getElementById(t.getAttribute("popovertarget")||"");
if(c){
s=getComputedStyle(c);w=/flex/.test(s.display)&&/^row/.test(s.flexDirection);r=s.direction=="rtl";
if(f&&k==(w?"ArrowDown":r?"ArrowLeft":"ArrowRight")&&(m=keysIn(f))){
e.preventDefault();
if(!f.matches(SHOWN)){f._K=t;f.showPopover({source:t})}
c=m;o=1;k="ArrowDown"
}else if(!w&&k==(r?"ArrowRight":"ArrowLeft")&&(f=t.closest("[popover]"))&&f.contains(c)&&(u=f._K||d.querySelector(by(f)))&&(m=u.closest("[popover]"))&&m!=f&&m.matches(SHOWN)){
e.preventDefault();f.hidePopover();u.focus({preventScroll:true,focusVisible:true});return
}else if(!w&&/^Arrow[LR]/.test(k)&&(f=t.closest("[popover]"))&&f.contains(c)&&(u=f._K||d.querySelector(by(f)))&&(m=u.closest("[data-keys]"))&&!m.closest("[popover]")&&(a=items(m,u)).length>1&&/^row/.test(getComputedStyle(m).flexDirection)){
e.preventDefault();f.hidePopover();
u=a[(a.indexOf(u)+(k=="ArrowRight"!=r?1:-1)+a.length)%a.length];
u.focus({focusVisible:true});
f=u.matches(q)&&d.getElementById(u.getAttribute("popovertarget")||"");
if(f&&(m=keysIn(f))){f._K=u;f.showPopover({source:u});(a=items(m)[0])&&a.focus({focusVisible:true})}
return
}
}else if(f&&!f.matches(SHOWN))f=0
}else{
a=[...d.querySelectorAll("[popover]:not([popover=manual]):is(:popover-open)")];
f=a.find(x=>!a.some(y=>y!=x&&(x.contains(y)||x.querySelector(by(y)))));
if(f&&!(t.contains(f)&&t.matches("body,main,dialog"))&&!(z&&f.contains(t)))f=0
}
if(!c){if(!f||!z&&!v)return;o=1;c=keysIn(f);if(!c)return}
if(z){
u=f._K;
setTimeout(()=>{var x=d.activeElement;if(!f.matches(SHOWN)&&(!x||x==t||x==d.body||f.contains(x)))[u,...d.querySelectorAll(by(f))].some(x=>x&&(x.focus({preventScroll:true,focusVisible:true}),d.activeElement==x))});
return
}
a=items(c,t);
m=a.length;i=a.indexOf(t);
if(!m||!o&&i<0)return;
f=k=="Home"?0:k=="End"?m-1:o?k=="ArrowDown"?0:m-1:(i+(k=="ArrowDown"||k!="ArrowUp"&&(k=="ArrowRight")!=r?1:-1)+m)%m;
e.preventDefault();a[f].focus({focusVisible:true})
})})())`

/**
 * Added only when a form of the page needs it: a field inside or beside states, a `valid` trigger, or a language's own words for a wrong field.
 * Listeners on the document, put there once (see `KEYS_SOURCE`), before the ones of the page's own controls.
 * A browser cannot point at a wrong field that does not show, and then does nothing at all: before it tries, the first wrong field is shown: from the
 * outermost block that hides it inwards, a dialog, a popover or a details opens, and a state takes the first value some control around it (a step, a tab, a
 * toggle) gives it that shows the block, or the one it had before the first press (a form with no way back names it nowhere). The states script does the write (`_P`), so every control stays in step.
 * The second tool script sends the event to the label of a field with words the visitor has yet to see: it is shown, and nothing is said of it.
 * A reset takes the words off too: a field back at a value that is right would hold its form with them.
 * A button with `data-valid` acts only when the fields of its form that show are right.
 */
export const FORM_SOURCE = `;document._A||(document._A=1,(function(){
var d=document,told,on=(n,g)=>EventTarget.prototype.addEventListener.call(d,n,g,true),
shows=t=>t.checkVisibility?t.checkVisibility({visibilityProperty:1}):t.getClientRects().length,
turn=t=>d._P&&[...d.querySelectorAll("[data-s-on]")].some(b=>b.getAttribute("data-s-on").split(" ").some(s=>{
var p=s.split(":"),k="data-s-"+p[2],h=/^(set|toggle|step)$/.test(p[1])&&b.closest("["+k+"]"),was;
if(!h||!h.contains(t))return;
was=h.getAttribute(k);
if((p[1]=="set"?[p[3]]:p[1]=="toggle"?["on","off"]:p[3].split(".").slice(1)).concat((h._first||{})[k]||[]).some(v=>(d._P(h,k,v),shows(t))))return 1;
d._P(h,k,was)
})),
show=t=>{
var p=t.parentElement;
if(p)show(p);
if(p&&p.localName=="details")p.open=true;
if(!shows(t)&&(!p||shows(p)))t.localName=="dialog"?t.showModal():t.popover?t.showPopover():turn(t);
return shows(t)
};
on("invalid",e=>{
var t=e.target,f=t.validity&&t.form,m=f&&f.getAttribute(t.validity.valueMissing?"data-missing":"data-wrong");
if(m&&(t.validity.valueMissing||!t.validity.customError))t.setCustomValidity(m);
if(!told&&(shows(t)||show(t))){told=1;setTimeout(()=>told=0)}
});
["input","change"].map(n=>on(n,e=>{
var t=e.target;
if(t.form&&t.setCustomValidity)(t.type=="radio"&&t.name?[...t.form.querySelectorAll("[type=radio]")].filter(x=>x.name==t.name):[t]).map(x=>x.setCustomValidity(""))
}));
on("reset",e=>e.target.querySelectorAll("input,select,textarea").forEach(x=>x.setCustomValidity("")));
on("click",e=>{
var b=e.target.closest&&e.target.closest("[data-valid]"),f=b&&b.closest("form");
if(f&&![...f.querySelectorAll("input,select,textarea")].every(x=>!shows(x)||x.reportValidity()))return e.preventDefault(),e.stopImmediatePropagation();
b=e.target.closest&&e.target.closest("[data-s-on]");
if(b)b.getAttribute("data-s-on").split(" ").map(s=>{
var p=s.split(":"),k="data-s-"+p[2],h=/^(set|toggle|step)$/.test(p[1])&&b.closest("["+k+"]");
if(h){h._first=h._first||{};h._first[k]=h._first[k]||h.getAttribute(k)}
})
})
})())`

/**
 * Added only when the page has a link to a part of itself that `current: "auto"` marks (`data-read`): as the page scrolls, `aria-current="location"` goes to the links of the part being read, the last one whose top has passed the header's room and an eighth of the window.
 * At the foot of the page it is the last part, or the one the address names when that shows. The parts are read in the order they stand on the page.
 * Listeners on the window, put there once (see `KEYS_SOURCE`); a page swapped in runs this text again, which only marks it.
 */
export const READ_SOURCE = `;document._R||(document._R=1,(()=>{
var d=document,w,at=a=>d.getElementById(decodeURIComponent(a.hash.slice(1))),
mark=()=>{
w=0;
var r=d.documentElement,links=[...d.querySelectorAll("[data-read]")],
top=(parseFloat(getComputedStyle(r).scrollPaddingTop)||0)+innerHeight/8,
end=r.scrollHeight-innerHeight-scrollY<2&&scrollY>0,
all=links.map(at).filter((t,i,l)=>t&&t.getClientRects().length&&l.indexOf(t)==i).map(t=>[t,t.getBoundingClientRect().top]).sort((a,b)=>a[1]-b[1]),
now=(end?all.find(x=>"#"+encodeURIComponent(x[0].id)==location.hash&&x[1]>=0)||all[all.length-1]:all.filter(x=>x[1]<=top).pop()||[])[0];
links.forEach(a=>now&&at(a)==now?a.setAttribute("aria-current","location"):a.removeAttribute("aria-current"))
},soon=()=>w=w||requestAnimationFrame(mark);
["scroll","resize","hashchange","load"].map(n=>EventTarget.prototype.addEventListener.call(window,n,soon,{passive:true}));
document._Rm=soon
})()),document._Rm()`

/**
 * Added only when the page needs it: a dialog opened from inside a popover, a menu folded into a details, or a button that its own click hides. It keeps the keyboard's place; listeners on the document, put there once.
 * A closed dialog gives the focus back to its opener, which a popover that closed under it no longer draws: the button that opened that popover gets it.
 * A button that hid itself hands the focus to the nearest one that changes the same state or value.
 * An open menu closes on Escape (the focus goes to its summary) and on a press outside it.
 */
export const LAYER_SOURCE = `;document._L||(document._L=1,(function(){
var d=document,on=(n,g)=>EventTarget.prototype.addEventListener.call(d,n,g,true),
shows=x=>x.checkVisibility?x.checkVisibility({visibilityProperty:1}):x.getClientRects().length,
lost=()=>!d.activeElement||d.activeElement==d.body||!shows(d.activeElement),
to=x=>x.focus({preventScroll:true}),
used={},
back=(id,n)=>id&&n&&[used[id],...d.querySelectorAll("[commandfor="+JSON.stringify(id)+"],[popovertarget="+JSON.stringify(id)+"]")].some(b=>{
if(!b||!b.isConnected||d.getElementById(id).contains(b))return;
if(shows(b))return to(b),1;
var p=b.parentElement.closest("[popover],dialog");
return p&&back(p.id,n-1)
}),
keys=b=>((b.getAttribute("data-s-on")||"")+" "+(b.getAttribute("data-l-on")||"")).split(" ").filter(x=>/^click:(set|toggle|step|value)/.test(x)).map(x=>x.split(":")[2]),
menus=".s-dd[open]";
on("close",e=>{e.target.localName=="dialog"&&setTimeout(()=>lost()&&back(e.target.id,4))});
on("click",e=>{
var b=e.target.closest&&e.target.closest("button"),k=b&&d.activeElement==b?keys(b):[],o=b&&(b.getAttribute("commandfor")||b.getAttribute("popovertarget"));
if(o)used[o]=b;
if(k[0])setTimeout(()=>{
if(shows(b)||!lost())return;
for(var p=b;p=p.parentElement;){var x=[...p.querySelectorAll("button")].find(x=>shows(x)&&keys(x).some(y=>k.includes(y)));if(x)return to(x)}
})
});
on("pointerdown",e=>d.querySelectorAll(menus).forEach(m=>m.contains(e.target)||(m.open=false)));
on("keydown",e=>{
var m=e.key=="Escape"&&!e.isComposing&&[...d.querySelectorAll(menus)].pop();
if(m){m.open=false;if(m.contains(d.activeElement))m.querySelector("summary").focus()}
})
})())`

/**
 * Added only when the page needs it: a state that follows a field, or `disabled` and `current` in a `when` entry. Listeners on the document, put there once; it finds its elements anew at each change.
 * `data-sf` on a holder: `<state>:<data-fo of the field or block>:<none>.<value>…`. A choice gives its value, a tick on or off, any other field and a block whether they are right.
 * `data-w`: `[<attribute>, <value>, { d: disabled, c: current, o: hidden }]`, a later entry over an earlier one; with an act's name in the fourth place, that act is offered (a word of `data-t`) while one such entry holds. A control in a block that is hidden so is switched off (`data-no`): it is not sent, checked or read, and gives no answer.
 * The block is marked too (`data-nb`): nobody was asked what is in it, so a state that follows it is off, while a hidden field inside a block that shows counts as right.
 * A run repeats until nothing changes, at most once for each state and once more, so a chain settles in any order and a circle ends. It then drops what it wrote from the observer, or a circle would start the next run for ever.
 * `data-pre` on a control of such a block: the choice made in advance, set when its question first shows and never before, so that a page with no script does not send it.
 * `data-vf` on a field: the site value its control follows until the visitor changes it, and again after a reset.
 * Where the field sets that value too, a reset gives the value back what it held before the visitor's first change (`_fo`), unless something else has set it since the last one (`_fn`, read in the bubble phase, once the live script has heard the field).
 * A form that was saved starts from there: what was sent (`_fs`), or what the answer set, is what the next reset gives back. Only the form's own state counts: another live block in it saves nothing of the form.
 * `put` empties a control twice: a date emptied once by a script holds its form in Safari's engine, with no message.
 * `_B`: a tool's call was refused and its fields put back. It gives each control with its mark (`_fu`) from before the call, so a field follows again unless the visitor had changed it. A choice made in advance that the call uncovered is made again when its question next shows (`_fp`): on a control nobody changed that alters nothing else.
 * `_K` is the days part: it judges a date before the date is read here, whichever of the two hears the event first.
 * The history entry leaves out a form or a field with `autocomplete` off, which the browser gives nothing back; a tool's call can switch it off.
 * It keeps which fields the visitor changed (`f`: its name, or its key in a live form, and its place among those of the same), never what is in them, but beside a field that sets a value what that value held before (`_fo`), where the browser keeps the value anyway. The lists of a calendar (`_cs`) are not counted: they are not there yet when the page is read again. On a page they come back to, those fields hold what the browser gives back, also when that is empty
 * or not ticked, and the script writes to none of them. Each change saves at once, and so does each step over a `#` link: its entry has a state of its own, empty or with an older list. A page nobody changed writes nothing, and a state that is no object is another script's and stays. As the page goes it saves again only where another script has taken the entry's state since: in WebKit a write at that time can fall on the entry the visitor steps to, always on `pagehide`, and on `beforeunload` when they step on at once. An iPhone fires no `beforeunload`, so there, and only where another script has replaced the state after the last change, the list is lost. The browser knows a changed field by its default, so `put` leaves the default alone and a reset puts value and choice again.
 * Chrome gives the text back after the scripts have run, and never to a control that is switched off: until `pageshow` a hidden one is marked only (`soft`). A press or a send ends that at once, so a hidden answer is never sent.
 * DOM methods are called through `Element.prototype`: a control's name can stand in the way of its form's.
 */
export const FOLLOW_SOURCE = `;document._W||(document._W=1,(function(){
var d=document,E=Element.prototype,C="input,select,textarea",on=(n,g)=>EventTarget.prototype.addEventListener.call(d,n,g,true),
all=(s,f,e)=>[...E.querySelectorAll.call(e||d.documentElement,s)].forEach(f),up=(e,s)=>E.closest.call(e,s),A=(e,k)=>E.getAttribute.call(e,k),S=(e,k,v)=>E.setAttribute.call(e,k,v),
first=t=>E.querySelector.call(up(t,"fieldset")||up(t,"label")||t,C)||t,
mark=i=>i.name||A(i,"data-key"),
like=k=>[...E.querySelectorAll.call(d.documentElement,C)].filter(i=>!i._cs&&mark(i)==k),
save=e=>{
var f=[],s=history.state||{};
all(C,i=>{
if(i._fu&&i.autocomplete!="off"&&(i.form||0).autocomplete!="off"){
var v=up(i,"[data-vf]"),x=[mark(i),like(mark(i)).indexOf(i)],n=v&&"culm-v-"+A(v,"data-vf");
try{if(n&&(v._fk=v._fk||sessionStorage[n]||localStorage[n])&&v._fo!=null&&v._fo!=v._fn)x[2]=v._fo}catch(e){}
f.push(x)
}
});
if(typeof s!="object"||e&&(s.f?e.type<"c":!f[0]))return;
try{history.replaceState(Object.assign({},history.state,{f:f}),"")}catch(e){}
},
val=t=>{
var x,c=[...E.querySelectorAll.call(t,C)],i=c[0]||{},no=i.localName&&A(i,"data-no")!=null;
if(t.localName=="fieldset")return !no&&(x=c.find(y=>y.checked))?x.value:"";
if(t.localName!="label")x=!up(t,"[data-nb]")&&c.every(y=>y.disabled||A(y,"data-no")!=null||y.validity.valid);
else if(i.localName=="select")return no?"":i.value;
else x=!no&&(i.type=="checkbox"?i.checked:i.value&&i.validity.valid);
return x?"on":"off"
},
at=e=>A(d.documentElement,"data-v-"+A(e,"data-vf")),
put=(i,v)=>{
if(i._cs)return;
if(i.type=="checkbox")i.checked=v=="true";
else if(i.type=="radio")i.checked=i.value==v;
else{
i.value=v;
if(!i.value)i.value="";
if(i._cz)i._cz()
}
},
run=()=>{
d._K&&d._K();
var n=2,m=1;
all("[data-vf]",e=>{
var v=at(e);
if(v==null||first(e)._fu||e._fv===v)return;
e._fv=v;
all(C,i=>put(i,v),e)
});
all("[data-sf]",h=>n+=A(h,"data-sf").split(" ").length);
for(;m&&n--;){
m=0;
all("[data-sf]",h=>A(h,"data-sf").split(" ").forEach(s=>{
var p=s.split(":"),k="data-s-"+p[0],l=p[2].split("."),t=E.querySelector.call(h,'[data-fo="'+p[1]+'"]'),v=t&&val(t);
if(!t)return;
if(!l.includes(v))v=l[0];
if(A(h,k)!=v){m=1;S(h,k,v)}
}));
var off=new Map;
all("[data-w]",e=>{
var o={},t={__proto__:null},w=A(e,"data-t")||"";
(e._ft=e._ft||JSON.parse(A(e,"data-w"))).forEach(x=>{
var k="data-"+x[0],h=x[0]&&(x[0][0]=="v"?d.documentElement:up(e,"["+k+"]")),y=!x[0]||h&&A(h,k)==x[1];
if(x[3])t[x[3]]=t[x[3]]||y;
else if(y)Object.assign(o,x[2])
});
var a=w.split(" ").filter(n=>n&&!(n in t)).concat(Object.keys(t).filter(n=>t[n])).join(" ");
if(a!=w)S(e,"data-t",a);
if("c"in o)o.c?S(e,"aria-current","page"):E.removeAttribute.call(e,"aria-current");
if(e.localName=="button"){if("d"in o)e.disabled=!!o.d}
else if("d"in o||"o"in o){
if("o"in o&&(e._fh||0)!=o.o){e._fh=o.o;e.toggleAttribute("data-nb",!!o.o);m=1}
all(C,c=>{
if(c._fd==null)c._fd=c.disabled;
var s=off.get(c)||[c._fd,0];
if("d"in o)s[0]=o.d;
s[1]=s[1]||o.o;
off.set(c,s)
},e)
}
});
off.forEach((s,c)=>{
var no=!!s[1],x=soft?c.disabled:!!(s[0]||no),v=A(c,"data-pre");
if(!no&&v!=null&&!c._fp){c._fp=1;if(!first(c)._fu&&(c.type=="radio"||c.type=="checkbox"||!c.value))put(c,v);m=1}
if(c.disabled!=x||no!=(A(c,"data-no")!=null))m=1;
c.disabled=x;
c.toggleAttribute("data-no",no);
if(A(c,"data-req")!=null)c.required=!no
})
}
M.takeRecords()
},
M=new MutationObserver(l=>{
l.forEach(m=>{
var t=m.target,s=m.attributeName;
if(s=="autocomplete")save();
if(s!="data-s-live"||t.localName!="form")return;
s=A(t,s);
all("[data-vf]",x=>{
if(s!="sending"&&s!="error"&&x._fs!=null)x._fo=at(x)==x._fn?x._fs:at(x);
x._fs=s=="sending"?at(x):null
},t);
save({type:"x"})
});
if(l.some(m=>m.type=="childList"||/^data-[sv]-/.test(m.attributeName)))run()
});
["input","change"].map(n=>{
on(n,e=>{
var i=e.target,v;
if(i.localName&&!(i=first(i))._fu){i._fu=1;save();if(v=up(i,"[data-vf]"))v._fo=at(v)}
run()
});
EventTarget.prototype.addEventListener.call(d,n,e=>{var v=e.target.localName&&up(e.target,"[data-vf]");if(v){v._fn=at(v);if(n<"d")save()}})
});
on("reset",e=>setTimeout(()=>{
all(C,i=>i._fu=i._fp=0,e.target);
all("[data-vf]",x=>{
x._fv=null;
if(x._fo!=null&&x._fo!=x._fn&&at(x)==x._fn)window.__culm.set(A(x,"data-vf"),x._fo);
x._fo=x._fn=null
},e.target);
save();run()
}));
d._B=l=>{l.forEach(x=>{var i=x[0],e=up(i,"[data-vf]");i._fu=x[3];i._fp=0;if(e)e._fv=null});save({type:"x"});run()};
var back=(performance.getEntriesByType("navigation")[0]||{}).type=="back_forward",soft=back,hard=()=>{if(soft){soft=0;run()}};
on("click",hard);
on("submit",hard);
addEventListener("beforeunload",save);
addEventListener("hashchange",save);
if(back)try{history.state.f.forEach(x=>{
var i=like(x[0])[x[1]];
if(i){i._fu=1;if(x[2]!=null&&(i=up(i,"[data-vf]")))i._fo=x[2]}
})}catch(e){}
M.observe(d.documentElement,{attributes:true,subtree:true,childList:true});
try{run()}catch(e){}
addEventListener("pageshow",()=>{
soft=0;
if(back)all("[data-vf]",e=>{
e._fv=null;
if(e._fo!=null&&e._fn==null)all(C,i=>{if((i.type=="checkbox"?""+i.checked:i.type!="radio"||i.checked?i.value:null)==at(e))e._fn=at(e)},e)
});
run()
});
})())`

/**
 * Added only when the page needs it: a block that says its words when they change (`data-say`), or a state that ends by itself
 * (`data-ls="<state>:<ms>:<initial>"` on its holder). One empty `role="status"` stands at the end of the page, and of each dialog
 * that needs one, before any words do. It looks only when words, a state, a site value or `open` change, so a motion does not wake it.
 */
export const SAY_SOURCE = `;document._Y||(document._Y=1,(function(){
var d=document,T=new Map,
say=e=>{
var x=(e.getClientRects().length?e.innerText:"").trim().replace(/\\s+/g," "),p=e.closest("dialog")||d.body,g;
if(e._sy===x)return;
g=[...p.children].find(c=>c._sr);
if(!g){g=d.createElement("div");g._sr=1;g.className="s-vh";g.setAttribute("role","status");p.append(g)}
if(e._sy!=null&&x)setTimeout(()=>{var i=d.createElement("p");i.textContent=x;g.append(i);setTimeout(()=>i.remove(),5e3)},50);
e._sy=x
},
run=l=>{
d.querySelectorAll("[data-say]").forEach(say);
l.forEach(m=>{
var h=m.target,k=m.attributeName,s=k&&h.getAttribute("data-ls");
if(s)s.split(" ").forEach(t=>{
var p=t.split(":");
if("data-s-"+p[0]!=k)return;
var o=T.get(h)||{},end=()=>{
if(d.hidden||[h,...h.querySelectorAll("[data-say]")].some(e=>e.hasAttribute("data-say")&&e.matches(":hover,:focus-within")))return o[k]=setTimeout(end,1e3);
d._P?d._P(h,k,p[2]):h.setAttribute(k,p[2])
};
T.set(h,o);clearTimeout(o[k]);
if(h.getAttribute(k)!=p[2])o[k]=setTimeout(end,+p[1])
})
})
};
new MutationObserver(l=>(l=l.filter(m=>m.type!="attributes"?!m.target._sr:/^(data-[sv]-|open$)/.test(m.attributeName)))[0]&&run(l)).observe(d.documentElement,{attributes:true,subtree:true,childList:true,characterData:true});
try{run([])}catch(e){}
})())`

/**
 * Added only on a site with a value that an address may give (`query`). `data-share` on the site element lists them:
 * `[<value>, <name in the address>, <t, n or b>, <session or local>, <pattern>]`. It writes the value where the live script reads it, before that
 * script starts, so the first request has it. After a page swap this runs again, and then the live script takes the value at once.
 */
export const SHARE_SOURCE = `;(function(){
var w=window,q=new URLSearchParams(location.search),go=(n,x)=>w.__culm&&w.__culm.set(n,x);
try{var e=document.querySelector("[data-share]");e&&JSON.parse(e.getAttribute("data-share")).forEach(v=>{
var x=q.get(v[1]);
if(!x||x.length>200||/[\\0-\\x1f\\x7f]/.test(x)||v[4]&&!RegExp("^(?:"+v[4]+")$","u").test(x))return;
if(v[2]=="n"){x=x.trim()?+x:NaN;if(!isFinite(x))return}
if(v[2]=="b"){if(x!="true"&&x!="false")return;x=x=="true"}
try{w[v[3]+"Storage"].setItem("culm-v-"+v[0],JSON.stringify(x))}catch(e){}
go(v[0],x);w.addEventListener("DOMContentLoaded",()=>go(v[0],x))
})}catch(e){}
})()`

/**
 * Added only for a page with the live script on a site that keeps a value for `visits`: such a value follows the other open tabs.
 * It reads what the storage holds now, not what the event says, so a tab never writes back a text that another tab has replaced:
 * `set` then finds the same text there, which makes no new event. A text of another type is not ours and changes nothing.
 * Another person may stand behind any new text, so a live block that sends the value first loses its rows and lets go of the request on its way, and then asks again.
 * A block that waits for a submit or a press does not ask, and loses its rows too. A write on its way goes on and keeps its state, for the visitor has to learn how it ended; the live script draws no rows for a value that has changed since.
 * Tabs whose replies store different texts would make each other ask for ever. So what a visitor does in any tab is stamped in the storage (`culm-t`), and under one stamp
 * a tab asks for a text once in a minute. When it comes back sooner, a block shows its error, with no rows, and asks once a visitor acts in this tab. `initial` always asks.
 * It asks through `scan`, with a load trigger of its own: `run` is the live script's.
 */
export const TABS_SOURCE = `;(function(){
var w=window,d=document,Z,Y,G,H=[],put=(i,k,v)=>Element.prototype.setAttribute.call(i,k,v),
ask=i=>{
var b=d.createElement("p"),u=d.createElement("p"),o=i.id;
b.append(u);
put(i,"id","culm-t");put(u,"data-l-on","x:load:culm-t");
w.__culm.scan(b);u.dispatchEvent(new Event("x"));
o?put(i,"id",o):i.removeAttribute("id")
};
if(d._Q)return;
d._Q=1;
["click","input","submit","visibilitychange"].map(n=>addEventListener(n,e=>{if(e.isTrusted){try{w.localStorage.setItem("culm-t",Date.now())}catch(e){}H.splice(0).map(ask)}},true));
addEventListener("storage",e=>{try{
var s=w.localStorage,z=s.getItem("culm-t"),j=JSON.parse(d.getElementById("culm-live").textContent),y=performance.now();
if(!G||z!=Z||y-Y>6e4){Z=z;Y=y;G={}}
if(e.storageArea==s)for(let n in j.v)try{
var k="culm-v-"+n,a=j.v[n],x=a[1],t=s.getItem(k),no=0;
if(a[2]!="visits"||a[3]||e.key!=null&&e.key!=k)continue;
if(t!=null){t=JSON.parse(t);if(typeof t!=typeof x||t===1/0||t===-1/0)continue;x=t}
if(w.__culm.get(n)===x)continue;
if(x!==a[1]){no=G[k+x];G[k+x]=1}
var l=[...d.querySelectorAll("[data-l]")].filter(i=>i._a&&Object.values(i._c.send||{}).some(x=>x.value==n)).filter(i=>{
var c=i._c,q=c.load=="submit"||c.load=="trigger"&&(j.s[c.source]||[])[2]=="POST";
if(!q){i._a.abort();i._a=new AbortController}
if(!q||i._d&&!i._L)put(i,"data-s-live",no&&!q?i._d?"error":"ready":"loading");
i._d=i._d&&i._d.map(r=>r.remove())&&[];
return !q
});
w.__culm.set(n,x);
if(no)l.map(i=>{clearTimeout(i._t);H.includes(i)||H.push(i)})
}catch(e){}
}catch(e){}})
})()`

/**
 * Added only for a page with the live script that asks a source with cookies, or on a site that has a secret or a value kept for the tab or between visits. A page that Back brings
 * from the browser's cache still holds what it had, though the visitor may have signed out since. It is hidden as it leaves, all of it: a block with its own `visible`, a mark, a tip or a dialog too, so a style of its own takes them; and it looks before it shows:
 * a secret that changed, that is gone, or that was never stored (nobody can say if it holds), a value that is gone, any change on a page with live data, or
 * a source that sends cookies: it loads again (a text that is gone parses to null, which is no value). Other new values are set in place, and what was typed stays, but never a password.
 * It never stays blank: as it leaves it gets an empty state, its title as a link to itself, which an animation shows after 2 s. That needs no script, so it comes too
 * when scripts are off by then, and when the new load brings no page. What the page held is taken out first.
 */
export const BACK_SOURCE = `;(function(){
var w=window,d=document,h=d.documentElement,R,N,S,wait=()=>N.animate({visibility:["hidden","visible"]},{delay:2e3,duration:1,fill:"both"});
if(d._J)return;
d._J=1;
var conf=()=>JSON.parse(d.getElementById("culm-live").textContent),
text=(n,a)=>{try{return w[{tab:"sessionStorage",visits:"localStorage"}[a[2]]].getItem("culm-v-"+n)}catch(e){return null}};
addEventListener("pagehide",e=>{
if(!e.persisted)return;
h.style.visibility="hidden";
R=0;
try{
N=d.createElement("a");N.href=location.pathname+location.search;N.textContent=d.title;
N.style.cssText="position:fixed;inset:0;z-index:99999;display:grid;place-content:center;background:Canvas;color:LinkText";
S=d.createElement("style");S.textContent="body{opacity:0!important}:is(#a,body,body *),:is(#a,body *)::before,:is(#a,body *)::after,::backdrop{visibility:hidden!important;transition:none!important}";
h.append(S,N);wait();
var v=conf().v,r={};for(var n in v)r[n]=text(n,v[n]);R=r}catch(e){}
});
addEventListener("pageshow",e=>{
if(!e.persisted)return;
var ok=R,put=[];
try{
var c=conf(),s=Object.values(c.s);
if(s.some(x=>x[3]))ok=0;
for(let n in c.v){
var a=c.v[n],t=text(n,a),x;
if(a[2]=="view"&&!a[3]||(t==null?R[n]==null&&h.getAttribute("data-v-"+n)==(a[3]?"unset":""+a[1]):t==R[n]))continue;
if(a[3]||s[0]||typeof(x=JSON.parse(t))!=typeof a[1]||JSON.stringify(x)!=t)ok=0;
put.push([n,x])
}
if(ok){
put.map(p=>w.__culm.set(p[0],p[1]));
d.querySelectorAll("[type=password]").forEach(i=>i.value="");
N.remove();S.remove();h.style.visibility=""
}
}catch(e){ok=0}
if(!ok){location.reload();d.body.textContent="";wait()}
})
})()`

/**
 * Added only for a date field with `"today"` or `days`. `data-day` on its input: `{ min?: 1, max?: 1, days?: <0 is Sunday>[], say? }`.
 * It listens in the bubble phase: the form part clears a field's message in the capture phase of the same event. `_K` is its look at every date, which the follow part calls before it reads one, so this part stands before that one.
 */
export const DAYS_SOURCE = `;document._K||(document._K=(function(){
var d=document,L,
now=()=>{var t=new Date;return new Date(t-t.getTimezoneOffset()*6e4).toISOString().slice(0,10)},
name=n=>new Intl.DateTimeFormat(L,{weekday:"long",timeZone:"UTC"}).format(Date.UTC(2023,0,1+n)),
set=e=>{
var o=JSON.parse(e.getAttribute("data-day"));
["min","max"].map(k=>{if(o[k]&&e[k]!=now())e[k]=now()});
if(e._dy){e._dy=0;e.setCustomValidity("")}
if(o.days&&e.value&&!o.days.includes(new Date(e.value+"T00:00Z").getUTCDay())){
e._dy=1;e.setCustomValidity(o.say.replace("{days}",new Intl.ListFormat(L,{type:"disjunction"}).format(o.days.map(name))))
}
},
all=()=>{try{L=d.documentElement.lang||"en";d.querySelectorAll("input[data-day]").forEach(set)}catch(e){}};
["input","change","focusin"].map(n=>EventTarget.prototype.addEventListener.call(d,n,all));
EventTarget.prototype.addEventListener.call(d,"reset",()=>setTimeout(all));
new MutationObserver(all).observe(d.documentElement,{childList:true,subtree:true});
all();
return all
})())`

/**
 * Added only for a date field with a `calendar` (`data-cal` on its input): three selects, day, month and year, stand in for the browser's own
 * control, which stays in the form out of sight and holds the day as YYYY-MM-DD. Names and digits come from `Intl` in the page's language.
 * The days part runs before it, so a `min` of today is there to read. `_cz` on the input shows its value in the selects: the follow part calls it.
 * A link to the field and a click on its words go to the first list: the control they were for does not show.
 * Once one of the three is chosen the others are required, or a half date would be sent as none.
 * A browser that does not know the calendar, or a word for the three, leaves this before anything is changed and keeps its own control.
 */
export const CALENDAR_SOURCE = `;document._Z||(document._Z=1,(function(){
var d=document,L,D=864e5,
F=(l,o)=>new Intl.DateTimeFormat(l+"-u-ca-persian",Object.assign({timeZone:"UTC"},o)),P,
at=t=>{var o={};(P=P||F("en",{year:"numeric",month:"numeric",day:"numeric"})).formatToParts(t).forEach(p=>o[p.type]=parseInt(p.value));return[o.year,o.month,o.day]},
start=y=>{for(var t=new Date(0).setUTCFullYear(y+621,2,18);;t+=D){var a=at(t);if(a[1]==1&&a[2]==1)return t}},
day=(y,m)=>start(y)+(m<7?(m-1)*31:186+(m-7)*30)*D,
size=(y,m)=>m<7?31:m<12?30:(start(y+1)-day(y,12))/D,
num=n=>new Intl.NumberFormat(L,{useGrouping:false}).format(n),
name=k=>new Intl.DisplayNames(L,{type:"dateTimeField"}).of(k),
make=i=>{
if(F(L,{}).resolvedOptions().calendar!="persian")return;
var g=d.createElement("span"),l=i.closest("label"),A=k=>i.getAttribute(k),S={},busy,rq=i.required,dr=A("data-req")!=null,
a=i.min?Date.parse(i.min):-9e15,b=i.max?Date.parse(i.max):9e15,wd=JSON.parse(A("data-day")||"{}").days,
st=Math.max(1,Math.round(+i.step||1)),z=Date.parse(i.min||i.defaultValue)||0,
no=t=>t<a||t>b||(t-z)/D%st||wd&&!wd.includes(new Date(t).getUTCDay()),
now=at(Date.now()-new Date().getTimezoneOffset()*6e4)[0],
y1=i.min?at(a)[0]:Math.min(now,i.max?at(b)[0]:now)-100,y2=i.max?at(b)[0]:Math.max(now,y1)+10,
opt=(s,l)=>{var v=s.value;s.replaceChildren(new Option(s.getAttribute("aria-label"),""),...l.map(x=>{var o=new Option(x[1],x[0]);o.disabled=!!x[2];return o}));s.value=l.some(x=>x[0]==v&&!x[2])?v:""},
fill=()=>{var y=S.year.value,m=+S.month.value,f=y&&m&&day(+y,m);opt(S.day,[...Array(f?size(+y,m):31)].map((_,k)=>[k+1,num(k+1),f&&no(f+k*D)]))},
need=x=>{for(var k in S){S[k].setCustomValidity("");if(!dr)S[k].required=rq||!!x}},
out=()=>{
fill();
var y=S.year.value,m=+S.month.value,x=+S.day.value,v=y&&m&&x?new Date(day(+y,m)+(x-1)*D).toISOString().slice(0,10):"";
need(y||m||x);
if(i.value==v)return;
i.value=v;busy=1;
["input","change"].map(n=>i.dispatchEvent(new Event(n,{bubbles:true})));
busy=0
},
show=()=>{
if(busy)return;
var t=Date.parse(i.value),x=at(t||0);
if(!i.value||no(t)||x[0]<y1||x[0]>y2)x=["","",i.value=""];
S.year.value=x[0];S.month.value=x[1];fill();S.day.value=x[2];
need(i.value);i.setCustomValidity("")
};
g.className="s-cal";g.setAttribute("role","group");
A("aria-labelledby")?g.setAttribute("aria-labelledby",A("aria-labelledby")):g.setAttribute("aria-label",A("aria-label")||l.firstChild.textContent);
if(A("aria-describedby"))g.setAttribute("aria-describedby",A("aria-describedby"));
["day","month","year"].map(k=>{
var s=S[k]=d.createElement("select");
s.setAttribute("aria-label",name(k));
["class","data-req","aria-invalid"].map(n=>A(n)!=null&&s.setAttribute(n,A(n)));
s.required=i.required;s.disabled=i.disabled;s._fd=i._fd;s._cs=1;g.append(s)
});
opt(S.month,[...Array(12)].map((_,k)=>[k+1,F(L,{month:"long"}).format(day(1400,k+1))]));
opt(S.year,[...Array(Math.max(0,y2-y1+1))].map((_,k)=>[y1+k,num(y1+k)]));
if(i.id){S.day.id=i.id;i.removeAttribute("id")}
if(l)l.addEventListener("click",e=>g.contains(e.target)||S.day.focus());
["required","min","max","step","data-day","data-req"].map(k=>i.removeAttribute(k));
i.setCustomValidity("");i.style.display="none";i.after(g);i._cz=show;show();
g.addEventListener("change",e=>{e.stopPropagation();out()});
["input","change"].map(n=>i.addEventListener(n,show))
},
all=()=>{L=d.documentElement.lang||"en";d.querySelectorAll("input[data-cal]").forEach(i=>{if(!i._cd){i._cd=1;try{make(i)}catch(e){}}})};
EventTarget.prototype.addEventListener.call(d,"reset",()=>setTimeout(()=>d.querySelectorAll("input[data-cal]").forEach(i=>i._cz&&i._cz())));
new MutationObserver(all).observe(d.documentElement,{childList:true,subtree:true});
try{all()}catch(e){}
})())`

/**
 * Added only when the page has a video with `autoplay` (`data-auto`, which names the attribute of the state it writes). It plays while it is in view and the tab is shown, never by itself under reduced motion or Save-Data, and not again once the visitor has stopped it.
 * Where it does not start, by itself or because the browser refuses, its state says so, whatever it started at. A film that a swap took away lets go of its listeners.
 * A pause button that its own state hides hands the focus to the button that takes its place. A swap runs this text again: a video already wired is left alone, and one that the swap's parser made, with no address of its own to load from, is loaded again.
 */
export const FILM_SOURCE = `;document.querySelectorAll("video[data-auto]").forEach(v=>{
if(v._film)return;
v._film=1;
if(v.error)v.load();
var d=document,k=v.getAttribute("data-auto"),h=k&&v.closest("["+k+"]"),still=matchMedia("(prefers-reduced-motion:reduce)"),net=navigator.connection||{},seen,off,own,a=new AbortController,
go=()=>{
if(!v.isConnected)return a.abort(),eye.disconnect();
if(!seen||d.hidden||still.matches){if(!v.paused)own=1,v.pause()}
else if(!off&&!net.saveData&&v.paused)v.muted=true,v.play().catch(()=>v.paused&&say())
},
say=()=>{
var s=v.paused?"off":"on",b=d.activeElement,q='[data-s-on~="click:play:'+v.id+'"],[data-s-on~="click:pause:'+v.id+'"]',x=e=>e.getClientRects().length;
if(!h)return;
d._P?d._P(h,k,s):h.setAttribute(k,s);
if(b&&b.matches(q)&&!x(b)&&(b=[...d.querySelectorAll(q)].find(x)))b.focus()
};
v.addEventListener("pause",()=>{if(!own)off=1;own=0;say()});
v.addEventListener("play",()=>{off=0;say()});
var eye=new IntersectionObserver(e=>{seen=e.pop().isIntersecting;go()});
eye.observe(v);
d.addEventListener("visibilitychange",go,{signal:a.signal});
still.addEventListener("change",go,{signal:a.signal});
if(v.paused&&(still.matches||net.saveData))say()
})`

/**
 * Added only when the page has a button with a `shortcut` (`aria-keyshortcuts="Control+B Meta+B"`): Ctrl and the letter, or Cmd and the letter on a Mac, press the first such button that shows and is not disabled, so the key does what a click does.
 * With a modal dialog open only a button inside the one on top counts, as for the mouse: only that one is hit at its middle, since the rest is inert. While such a button shows, the browser's own action of the key is held back, pressed or not. A place where text is edited with its own bold and italic keeps its keys, and a letter of another alphabet is read by its place on the keyboard.
 * One listener on the document, put there once (see `KEYS_SOURCE`).
 */
export const SHORTCUT_SOURCE = `;document._G||(document._G=1,(()=>{
var d=document,mac=/Mac|iP/.test(navigator.platform);
EventTarget.prototype.addEventListener.call(d,"keydown",e=>{
var k=e.key||"",m,b,l;
if(e.defaultPrevented||e.isComposing||e.altKey||e.shiftKey||e.ctrlKey==mac||e.metaKey!=mac||e.target.isContentEditable)return;
k=/^[a-z]$/i.test(k)?k.toUpperCase():/^[ -~]*$/.test(k)?"":(/^Key(.)$/.exec(e.code)||"")[1];
if(!k)return;
l=[...d.querySelectorAll(':is(button,a[href])[aria-keyshortcuts="Control+'+k+" Meta+"+k+'"]')].filter(x=>x.checkVisibility?x.checkVisibility({visibilityProperty:1}):x.getClientRects().length);
if(!l[0])return;
e.preventDefault();
m=[...d.querySelectorAll(":is(:modal)")];
m=m.find(x=>(b=x.getBoundingClientRect(),(d.elementFromPoint(b.x+b.width/2,b.y+b.height/2)||d.body).closest(":modal")==x))||m.pop();
b=l.find(x=>!x.disabled&&x.getAttribute("aria-disabled")!="true"&&!x.closest("[inert]")&&(!m||m.contains(x)));
if(b&&!e.repeat)b.click()
})
})())`
