// puppeteer-core@26.3.0
import e from"ws";import{t}from"./Debug-4c8c2df3.js";import{t as n}from"./version-d0e966ed.js"
/**
* @license
* Copyright 2018 Google Inc.
* SPDX-License-Identifier: Apache-2.0
*/
;var r=class r{static create(t,i,a,o={}){return new Promise((s,c)=>{let l=new e(t,[],{followRedirects:!0,perMessageDeflate:!1,allowSynchronousEvents:!1,maxPayload:o.maxPayload??268435456,handshakeTimeout:o.handshakeTimeout,headers:{"User-Agent":`Puppeteer ${n}`,...i}}),u=!1;if(o.onResponseHeaders){let e=o.onResponseHeaders;l.once(`upgrade`,t=>{try{e(t.headers)}catch(e){u=!0,l.terminate(),c(e)}})}l.addEventListener(`open`,()=>{if(!u)return u=!0,s(new r(l,a,o))}),l.addEventListener(`error`,e=>{u||(u=!0,c(e))})})}#e;#t;#n;onmessage;onclose;constructor(e,n,r={}){this.#e=e,this.#t=n,this.#e.addEventListener(`message`,e=>{this.onmessage&&this.onmessage.call(null,e.data)}),this.#e.addEventListener(`close`,()=>{this.#i(),this.onclose&&this.onclose.call(null)}),this.#e.addEventListener(`error`,e=>{this.#t?.(t.error)?.(e)}),r.keepAlive&&this.#r(r.keepAliveIntervalMs??3e4)}#r(e){let t=!1;this.#e.on(`pong`,()=>{t=!1}),this.#n=setInterval(()=>{t?this.#e.terminate():(t=!0,this.#e.ping())},e),this.#n.unref?.()}#i(){this.#n!==void 0&&(clearInterval(this.#n),this.#n=void 0)}send(e){this.#e.send(e)}close(){this.#i(),this.#e.close()}};export{r as NodeWebSocketTransport};