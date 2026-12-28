import {useLayoutEffect,useRef,type ReactNode} from 'react';
import {CadIcon} from '../cad/Cad';

const dialogIcons={
  jobs:'properties',new:'new',rename:'draw',switch:'save',example:'folder',library:'library',geometry:'draw',
  review:'import',import:'import',preferences:'saw',diagnostics:'properties',help:'report',
  settings:'saw',find:'zoom',view:'fit',output:'export',report:'report',verify:'verify',
  preset:'container',rotate:'rotate',stack:'sheets',views:'view3',zoom:'zoom',
  priority:'carton',vacancy:'view3',shortfall:'verify',arrange:'view3',
} as const;
type ModalProps={
  kind:keyof typeof dialogIcons;title:string;children:ReactNode;onClose:()=>void;locked?:boolean;
};

export default function Modal({kind,title,children,onClose,locked=false}:ModalProps) {
  const dialog=useRef<HTMLDialogElement>(null);
  useLayoutEffect(()=>{
    const d=dialog.current!;
    d.showModal();
    return ()=>d.close();
  },[]);
  return <dialog ref={dialog} className="modal cad-dialog" data-kind={kind} aria-label={title}
    onCancel={event=>{event.preventDefault();if(!locked)onClose();}}>
    <div className="cad-dialog-body">{children}</div>
    {/* The title is displayed above the body. Place its close button last in
        tab order so showModal still focuses the first original form control. */}
    <div className="cad-dialog-title">
      <CadIcon name={dialogIcons[kind]} size={20}/>
      <h2>{title}</h2>
      <button type="button" disabled={locked} aria-label="关闭窗口" title="关闭窗口（Esc）" onClick={onClose}>
        <CadIcon name="close" size={19}/>
      </button>
    </div>
  </dialog>;
}
