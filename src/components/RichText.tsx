import { Fragment } from 'react';

export function RichText({text}:{text:string}) {
  return <>{text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\((?:#ch\/[a-z0-9/-]+|https:\/\/[^\s)]+)\)|\*[^*\n]+\*)/g).map((part,i)=>{
    if (part.startsWith('**') && part.endsWith('**') && part.length>4) return <strong key={i}><RichText text={part.slice(2,-2)}/></strong>;
    if (part.startsWith('`') && part.endsWith('`') && part.length>1) return <code className="bb-inline-code" key={i}>{part.slice(1,-1)}</code>;
    if (part.startsWith('*') && part.endsWith('*') && part.length>1) return <em key={i}>{part.slice(1,-1)}</em>;
    const link=/^\[([^\]]+)\]\((#ch\/[a-z0-9/-]+|https:\/\/[^\s)]+)\)$/.exec(part);
    if (link) return <a key={i} href={link[2]}>{link[1]}</a>;
    return <Fragment key={i}>{part}</Fragment>;
  })}</>;
}
