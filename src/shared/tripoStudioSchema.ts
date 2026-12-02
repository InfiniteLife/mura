import { studioContracts } from './tripoStudioContracts'
import type { TripoField, TripoSetting } from './tripoCatalogSchema'

export interface StudioSchema {
  type: string; enum?: readonly (string|number)[]; default?: TripoSetting
  properties?: Readonly<Record<string, StudioSchema>>; required?: readonly string[]; items?: StudioSchema
  minimum?: number; maximum?: number; minLength?: number; maxLength?: number; minItems?: number; maxItems?: number; uniqueItems?: boolean; format?: string
}
export type StudioTool = keyof typeof studioContracts
export const studioTools = Object.keys(studioContracts) as StudioTool[]
export const isStudioTool = (name: unknown): name is StudioTool => typeof name === 'string' && Object.hasOwn(studioContracts,name)
export const studioSchema = (tool: StudioTool): StudioSchema => studioContracts[tool]
export const studioLabel = (key:string) => key.replace(/^tripo_/, '').replaceAll('_',' ').replace(/\b(id|uv|pbr|fbx)\b/g,s=>s.toUpperCase()).replace(/^./,s=>s.toUpperCase())
const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i

export function validateStudioValue(s: StudioSchema, value: unknown, label: string): void {
  const bad = () => { throw new Error('Check '+label+': the value does not match the Studio tool settings.') }
  if (s.enum && !s.enum.some(v=>v===value)) bad()
  switch (s.type) {
    case 'boolean': if (typeof value !== 'boolean') bad(); break
    case 'integer': case 'number':
      if (typeof value!=='number' || !Number.isFinite(value) || (s.type==='integer' && !Number.isSafeInteger(value)) ||
          value<(s.minimum??-Infinity) || value>(s.maximum??Infinity)) bad()
      break
    case 'string': {
      if (typeof value!=='string') return bad()
      const n=Array.from(value).length
      if(n>(s.maxLength??10000))throw new Error(label+' allows up to '+(s.maxLength??10000)+' characters.')
      if (n<(s.minLength??0) || s.format==='uuid' && !uuid.test(value)) bad()
      break
    }
    case 'array':
      if (!Array.isArray(value) || !s.items || value.length<(s.minItems??0) || value.length>(s.maxItems??128)) return bad()
      if (s.uniqueItems && new Set(value.map(v=>JSON.stringify(v))).size!==value.length) bad()
      value.forEach((v,i)=>validateStudioValue(s.items!,v,label+' '+(i+1)))
      break
    case 'object': {
      if (!value || typeof value!=='object' || Array.isArray(value)) return bad()
      const p=s.properties??{}
      for (const k of s.required??[]) if (!Object.hasOwn(value,k)) throw new Error(studioLabel(k)+' is required.')
      for (const [k,v] of Object.entries(value)) {
        if (!Object.hasOwn(p,k)) throw new Error('Unexpected Studio field in '+label+'.')
        validateStudioValue(p[k],v,studioLabel(k))
      }
      break
    }
    default: bad()
  }
}

export function studioField(key:string,s:StudioSchema,required:boolean):TripoField {
  const base={key,label:studioLabel(key),required,default:s.default}
  if(s.enum) return {...base,kind:'select',options:s.enum.map(String).filter(Boolean)}
  if(s.type==='boolean') return {...base,kind:'boolean'}
  if(s.type==='number'||s.type==='integer') return {...base,kind:s.type,min:s.minimum,max:s.maximum}
  if(s.type==='array'||s.type==='object') return {...base,kind:'text',structured:s,maxLength:65536}
  return {...base,kind:'text',maxLength:s.maxLength,unicodeLength:true,help:s.format==='uuid'?'Use the ID from your Studio account, not a developer API task ID.':undefined}
}
export function studioWireValue(s:StudioSchema,v:TripoSetting):unknown {
  if(s.type==='array'||s.type==='object') {
    try { return JSON.parse(String(v)) } catch { throw new Error('Incomplete structured Studio setting.') }
  }
  return s.enum && s.type==='integer' ? Number(v) : v
}
