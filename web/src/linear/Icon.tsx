const paths={
  plus:'M12 5v14M5 12h14',
  cross:'M6 6l12 12M6 18 18 6',
  down:'m6 9 6 6 6-6',
  folder:'M3 6V4h7l2 3h9v12H3zM3 10h18',
  import:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  export:'M12 16V3m-5 5 5-5 5 5M4 14v6h16v-6',
  bars:'M3 4h18v6H3zM3 14h18v6H3zM9 4v6m5 4v6',
  table:'M3 4h18v16H3zM3 9h18M3 14h18M10 9v11',
  list:'M9 5h12M9 12h12M9 19h12M3 5h1M3 12h1M3 19h1',
  help:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM9 9a3 3 0 1 1 5 2c-1 1-2 1-2 3m0 3v.1',
  undo:'M9 4 3 10l6 6M3 10h11a6 6 0 0 1 0 12',
  redo:'M15 4l6 6-6 6m6-6H10a6 6 0 0 0 0 12',
  print:'M6 8V3h12v5M6 17H3V8h18v9h-3M6 14h12v7H6zM17 11h1',
  play:'M6 4v16l14-8z',
  ok:'m4 12 5 5L20 6',
  stop:'M5 5h14v14H5z',
  trash:'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
  ruler:'M2 6h20v12H2zM6 6v4m4-4v6m4-6v4m4-4v6',
};
export function Icon({name,size=16}:{name:keyof typeof paths;size?:number}){
  return <svg width={size} height={size} viewBox="0 0 24 24" fill={name==='play'||name==='stop'?'currentColor':'none'}
    stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={paths[name]}/>
  </svg>;
}
export function color(index:number) {
  return ['#66c8ae','#83bcf5','#ffb66c','#b2a3ec','#f18f93','#82d2dd','#a6ce75','#ed97cb'][index]||
    `hsl(${(index*137.508)%360},65%,73%)`;
}
