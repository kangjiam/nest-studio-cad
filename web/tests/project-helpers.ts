import {expect,type Download,type Page} from '@playwright/test';
export async function openExamples(page:Page){await page.locator('.project-menu>summary').click();await page.getByRole('button',{name:'打开示例',exact:true}).click();}
export async function openPreferences(page:Page,input:'mouse'|'keyboard'='mouse'){
  const menu=page.locator('.project-menu');
  const summary=page.locator('.project-menu>summary');
  const preferences=menu.getByRole('button',{name:'偏好设置',exact:true});
  if(input==='keyboard'){
    await summary.press('Enter');
    await preferences.press('Enter');
  }else{
    await summary.click();
    await preferences.click();
  }
  const dialog=page.getByRole('dialog',{name:'偏好设置',exact:true});
  await expect(dialog).toBeVisible();
  await expect(menu).toHaveJSProperty('open',false);
  return dialog;
}
export async function downloadDiagnostics(page:Page):Promise<Download>{
  const preferences=await openPreferences(page);
  const pending=page.waitForEvent('download');
  await preferences.getByRole('button',{name:'下载诊断文件',exact:true}).click();
  const file=await pending;
  expect(file.suggestedFilename()).toBe('sparrow-studio-diagnostics.zip');
  return file;
}
export async function finishSwitch(page:Page){
  const guard=page.getByRole('dialog',{name:'切换项目前要保存副本吗？',exact:true});
  await expect.poll(async()=>await guard.isVisible()||await page.getByRole('dialog').count()===0).toBe(true);
  if(await guard.isVisible())await guard.getByRole('button',{name:'放弃更改并切换',exact:true}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}
export async function workshop(page:Page){await openExamples(page);await page.getByRole('button',{name:'打开示例',exact:true}).click();await finishSwitch(page);}

export async function newProject(page:Page){
  await page.locator('.project-menu>summary').click();
  await page.getByRole('button',{name:'新建项目',exact:true}).click();
  await page.getByRole('button',{name:'创建项目',exact:true}).click();
  await finishSwitch(page);
}
