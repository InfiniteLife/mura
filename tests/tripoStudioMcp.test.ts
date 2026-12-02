import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { StudioClient } from '../src/main/tripo/studioClient'
import { TripoClient } from '../src/main/tripo/client'

const data = (structuredContent: unknown) => ({ content:[], structuredContent })
const url = 'https://cdn.tripo3d.ai/objects/ref.png?signed=fixture'
const grant = (fields = {}) => data({ upload_grant:{
  object_key:'objects/ref.png', upload_url:url, required_headers:{'Content-Type':'image/png'},
  expire_time:new Date(Date.now()+60_000).toISOString(), ...fields,
} })
const args = { family:'hd', model_version:'v3.1-20260211', texture:false, prompt_text:'a lantern' }

describe('Tripo Studio adapter', () => {
  it('sends exactly the declared original image bytes to the grant without credentials', async () => {
    const call=vi.fn().mockResolvedValue(grant({required_headers:{'Content-Type':'image/png','Content-Length':'3',
      'If-None-Match':'*','X-Amz-Meta-Owner-User-Id':'fixture-owner'}})), fetcher=vi.fn<typeof fetch>().mockResolvedValue(new Response())
    const studio=new StudioClient(call,fetcher), bytes=Buffer.from('fixture').subarray(2,5)
    expect(await studio.upload(bytes,'image.png','image/png')).toBe('objects/ref.png')
    expect(call).toHaveBeenCalledWith('tripo_create_image_upload_grant',{content_type:'image/png',size_bytes:3},undefined)
    const [target,init]=fetcher.mock.calls[0]
    expect(String(target)).toBe(url)
    expect(init).toMatchObject({method:'PUT',credentials:'omit',redirect:'manual'})
    expect([...new Headers(init!.headers).entries()]).toEqual([['content-type','image/png'],['if-none-match','*'],['x-amz-meta-owner-user-id','fixture-owner']])
    expect(Buffer.from(await (init!.body as Blob).arrayBuffer())).toEqual(bytes)
  })
  it.each([{upload_url:'http://127.0.0.1/secret'}, {expire_time:'yesterday'}, {required_headers:{Authorization:'no'}},
    {required_headers:{'if-none-match':'other'}}, {required_headers:{'x-amz-meta-owner-user-id':'bad\r\nvalue'}},
    {required_headers:{'content-type':'image/jpeg'}}])('rejects an unsafe grant before upload', async fields => {
    const fetcher=vi.fn(), studio=new StudioClient(vi.fn().mockResolvedValue(grant(fields)),fetcher)
    await expect(studio.upload(Buffer.from('fixture'),'image.png','image/png')).rejects.toThrow()
    expect(fetcher).not.toHaveBeenCalled()
  })
  it('keeps Studio calls out of API transport and vice versa', async () => {
    const call=vi.fn(), key=randomUUID(), id=randomUUID(), fetcher=vi.fn()
    call.mockResolvedValue(data({task:{task_id:id},idempotency_key:key}))
    const studio=new StudioClient(call,fetcher)
    expect(await studio.submit('tripo_text_to_model',args,undefined,key)).toBe(id)
    expect(call).toHaveBeenCalledExactlyOnceWith('tripo_text_to_model',{...args,idempotency_key:key},undefined)
    await expect(studio.submit('/generation/text-to-model',args,undefined,key)).rejects.toThrow(/unsupported/i)
    await expect(new TripoClient('offline-fixture-key',fetcher).submit('tripo_text_to_model',args)).rejects.toThrow(/endpoint/)
    expect(fetcher).not.toHaveBeenCalled()
  })
  it('checks MCP application errors, task identity and model provenance even after transport success', async () => {
    const call=vi.fn(), id=randomUUID(), model=randomUUID(), key=randomUUID()
    const studio=new StudioClient(call,vi.fn())
    call.mockResolvedValueOnce({isError:true, content:[{type:'text',text:'do not surface signed=fixture'}]})
    await expect(studio.submit('tripo_text_to_model',args,undefined,key)).rejects.toThrow(/^Tripo Studio reported a tool error/)
    call.mockResolvedValueOnce(data({task:{task_id:randomUUID(),status:'success',model_ids:[model]}}))
    await expect(studio.task(id)).rejects.toThrow(/different/)
    for (const source of [randomUUID(),id]) {
      call.mockResolvedValueOnce({content:[{type:'text',text:JSON.stringify({task:{task_id:id,status:'success',model_ids:[model]}})}]})
      call.mockResolvedValueOnce(data({model:{model_id:model,source_task_id:source,model_url:url}}))
      if (source!==id) await expect(studio.task(id)).rejects.toThrow(/requested model/)
      else expect(await studio.task(id)).toMatchObject({status:'success',output:{studioAssets:[{kind:'model',assetId:model,url}]}})
      expect(call).toHaveBeenLastCalledWith('tripo_get_model_asset',{model_id:model},undefined)
    }
  })
  it('does not turn an unknown admission or missing lookup into a new submission', async () => {
    const call=vi.fn(), studio=new StudioClient(call,vi.fn()), key=randomUUID(), id=randomUUID()
    for (const result of [{found:false},{found:true,admission_unconfirmed:true,task:{task_id:id}}]) {
      call.mockResolvedValueOnce(data(result))
      await expect(studio.recover('tripo_text_to_model',key)).rejects.toThrow(/unconfirmed|unknown/)
      expect(call).toHaveBeenLastCalledWith('tripo_get_model_task_by_idempotency_key',{creation_tool:'tripo_text_to_model',idempotency_key:key},undefined)
    }
  })
})
