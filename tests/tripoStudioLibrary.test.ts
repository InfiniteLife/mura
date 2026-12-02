import { expect, it, vi } from 'vitest'
import type { BrowserWindow } from 'electron'
const mocks=vi.hoisted(()=>({open:vi.fn(),confirm:vi.fn(),pick:vi.fn()}))
vi.mock('electron',()=>({dialog:{showMessageBox:mocks.confirm,showOpenDialog:mocks.pick},net:{}}))
vi.mock('../src/main/tripo/studioConnection',()=>({StudioConnection:{open:mocks.open}}))
import { studioLookup, studioMetadata, studioUploadFile } from '../src/main/tripo/studioLibrary'

const window={} as BrowserWindow, signal=new AbortController().signal
it('rejects paid tools, invalid queries and forged uploads before opening a connection or a picker',async()=>{
  await expect(studioLookup('',window,'tripo_texture_model',{},false,signal)).rejects.toThrow()
  await expect(studioLookup('',window,'tripo_list_model_assets',{url:'https://unknown.invalid'},false,signal)).rejects.toThrow()
  await expect(studioLookup('',window,'tripo_list_model_assets',{page_size:51},false,signal)).rejects.toThrow()
  await expect(studioLookup('',window,'tripo_cancel_model_task',{},true,signal)).rejects.toThrow()
  await expect(studioUploadFile('',window,'unknown' as 'image',signal)).rejects.toThrow()
  expect(mocks.open).not.toHaveBeenCalled();expect(mocks.pick).not.toHaveBeenCalled()
})
it('defaults remote cancellation to keeping the task; declining never contacts Studio',async()=>{
  mocks.confirm.mockResolvedValueOnce({response:0})
  expect(await studioLookup('',window,'tripo_cancel_model_task',{task_id:'59aefbfb-5b60-4682-85c9-c91e05a54ad0'},false,signal)).toEqual({message:'Task left unchanged.'})
  expect(mocks.confirm.mock.calls[0][1]).toMatchObject({defaultId:0,cancelId:0})
  expect(mocks.open).not.toHaveBeenCalled()
})
it('returns useful metadata, not signed URLs, authorization headers or private grant responses',()=>{
  expect(studioMetadata({models:[{model_id:'sample',model_url:'https://cdn.tripo3d.ai/model.glb?sig=private',title:'https://cdn.tripo3d.ai/private',
    upload_grant:{object_key:'private'},Authorization:'private'}],next_page_token:'next'})).toEqual({models:[{model_id:'sample',title:'[remote address omitted]'}],next_page_token:'next'})
})
