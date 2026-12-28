import {useLayoutEffect,useRef,useState} from 'react';

// The comparison always fills the viewport. A window that supports native
// fullscreen can additionally hide its browser chrome for this session.
// This hook belongs to the editor so "Compare again" won't exit fullscreen.
export function useComparisonScreen(open:boolean) {
  const owner=useRef(false);
  const [full,setFull]=useState(false),[supported,setSupported]=useState(false);
  const root=document.documentElement;
  function enter() {
    if(!document.fullscreenEnabled||document.fullscreenElement||!root.requestFullscreen)return;
    owner.current=true;
    void root.requestFullscreen({navigationUI:'hide'}).then(()=>{
      if(!owner.current&&document.fullscreenElement===root)void document.exitFullscreen().catch(()=>{});
    }).catch(()=>{owner.current=false;setSupported(false);});
  }
  function exit() {
    const ours=owner.current;
    owner.current=false;
    if(ours&&document.fullscreenElement===root)void document.exitFullscreen().catch(()=>{});
  }
  useLayoutEffect(()=>{
    if(!open)return;
    const sync=()=>{
      if(!document.fullscreenElement)owner.current=false;
      setFull(document.fullscreenElement===root&&owner.current);
      setSupported(!!document.fullscreenEnabled&&(!document.fullscreenElement||owner.current));
    };
    sync();
    document.addEventListener('fullscreenchange',sync);
    enter();
    return ()=>{document.removeEventListener('fullscreenchange',sync);exit();};
  },[open]);
  return {full,toggle:supported?(full?exit:enter):undefined};
}
