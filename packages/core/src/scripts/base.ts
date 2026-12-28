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
var t=e.target,f=t.form,m=f&&f.getAttribute(t.validity.valueMissing?"data-missing":"data-wrong");
if(m&&(t.validity.valueMissing||!t.validity.customError))t.setCustomValidity(m);
if(!told&&(shows(t)||show(t))){told=1;setTimeout(()=>told=0)}
});
["input","change"].map(n=>on(n,e=>{
var t=e.target;
if(t.form&&t.setCustomValidity)(t.type=="radio"&&t.name?[...t.form.querySelectorAll("[type=radio]")].filter(x=>x.name==t.name):[t]).map(x=>x.setCustomValidity(""))
}));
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
 * Added only when the page has a video with `autoplay` (`data-auto`, which names the attribute of the state it writes). It plays while it is in view and the tab is shown, never by itself under reduced motion or Save-Data, and not again once the visitor has stopped it.
 * A pause button that its own state hides hands the focus to the button that takes its place. A swap runs this text again: a video already wired is left alone, and one that the swap's parser made, with no address of its own to load from, is loaded again.
 */
export const FILM_SOURCE = `;document.querySelectorAll("video[data-auto]").forEach(v=>{
if(v._film)return;
v._film=1;
if(v.error)v.load();
var d=document,k=v.getAttribute("data-auto"),h=k&&v.closest("["+k+"]"),still=matchMedia("(prefers-reduced-motion:reduce)"),net=navigator.connection||{},seen,off,own,
go=()=>{
if(!seen||d.hidden||still.matches){if(!v.paused)own=1,v.pause()}
else if(!off&&!net.saveData&&v.paused)v.muted=true,v.play().catch(()=>{})
},
say=()=>{
var s=v.paused?"off":"on",b=d.activeElement,q='[data-s-on~="click:play:'+v.id+'"],[data-s-on~="click:pause:'+v.id+'"]',x=e=>e.getClientRects().length;
if(!h)return;
d._P?d._P(h,k,s):h.setAttribute(k,s);
if(b&&b.matches(q)&&!x(b)&&(b=[...d.querySelectorAll(q)].find(x)))b.focus()
};
v.addEventListener("pause",()=>{if(!own)off=1;own=0;say()});
v.addEventListener("play",()=>{off=0;say()});
new IntersectionObserver(e=>{seen=e.pop().isIntersecting;go()}).observe(v);
d.addEventListener("visibilitychange",go);
still.addEventListener("change",go)
})`
