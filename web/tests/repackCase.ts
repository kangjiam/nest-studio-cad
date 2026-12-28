import {example,newCargo} from '../src/loading/model';

// Synthetic 42-vertex profile with a single lowest vertex when lying on its
// side. No legal elevated contact, so a successful plan must reserve floor.
export function irregularExample(){
  const draft=example();
  draft.items.push({...newCargo(),length:'473',width:'429',height:'550',weight:'98',name:'异形测试件',
    rotation:'manual',manualTurn:18,footprint:[
      [0,141],[5,115],[13,96],[27,70],[54,45],[93,24],[147,12],[203,7],[329,0],[389,2],[411,5],
      [430,20],[449,51],[462,88],[473,137],[472,172],[461,217],[451,238],[436,255],[414,264],
      [388,268],[360,267],[314,260],[268,252],[244,252],[238,265],[236,293],[236,347],[240,423],
      [220,429],[157,427],[108,423],[51,415],[15,409],[6,397],[14,373],[42,352],[107,327],[224,278],
      [230,254],[55,215],[12,189],
    ]});
  return draft;
}
