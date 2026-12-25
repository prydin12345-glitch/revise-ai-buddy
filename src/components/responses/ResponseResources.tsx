import { TextWithCode } from '@/components/CodeBlock';
import {BiologyVisual} from '@/components/biology/BiologyVisual';
import type {PrivateResponseKey} from '@/lib/response-contract';
import type { ResponseResource } from '@/lib/response-marking';
export function ResponseResources({resources = [],privateKey,solutionsReleased=false}:{resources?:ResponseResource[];privateKey?:PrivateResponseKey;solutionsReleased?:boolean}) {
  return <>{resources.map(resource => <section key={resource.id} aria-label={resource.title || 'Question data'} className="my-4 rounded-lg border border-border bg-muted/30 p-4">
    {resource.kind==='biology_visual'?<BiologyVisual resource={resource} privateKey={privateKey} solutionsReleased={solutionsReleased}/>:resource.kind === 'text' ? <><h3 className="mb-2 font-medium">{resource.title}</h3><p className="whitespace-pre-wrap"><TextWithCode text={resource.text} /></p></> : <div className="overflow-x-auto"><table className="w-full border-collapse text-sm"><caption className="mb-2 text-left font-medium text-foreground">{resource.title}</caption><thead><tr>{resource.columns.map((column,index) => <th key={index} scope="col" className="border border-border p-2 text-left"><TextWithCode text={column} /></th>)}</tr></thead><tbody>{resource.rows.map((row,index) => <tr key={index}>{row.map((cell,column) => <td key={column} className="border border-border p-2"><TextWithCode text={cell} /></td>)}</tr>)}</tbody></table></div>}
  </section>)}</>;
}
