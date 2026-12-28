import { Fragment } from 'react';

export function stripInlineMarkdown(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\((?:#ch\/[a-z0-9/-]+|https:\/\/[^\s)]+)\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1');
}

export function RichText({text}:{text:string}) {
  return <>{text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\((?:#ch\/[a-z0-9/-]+|https:\/\/[^\s)]+)\)|\*[^*\n]+\*)/g).map((part,i)=>{
    if (part.startsWith('**') && part.endsWith('**') && part.length>4) return <strong key={i}><RichText text={part.slice(2,-2)}/></strong>;
    if (part.startsWith('`') && part.endsWith('`') && part.length>1) return <code className="bb-inline-code" key={i}>{part.slice(1,-1)}</code>;
    if (part.startsWith('*') && part.endsWith('*') && part.length>1) return <em key={i}><RichText text={part.slice(1,-1)}/></em>;
    const link=/^\[([^\]]+)\]\((#ch\/[a-z0-9/-]+|https:\/\/[^\s)]+)\)$/.exec(part);
    if (link) {
      const external = link[2].startsWith('https://');
      return (
        <a
          key={i}
          href={link[2]}
          target={external ? '_blank' : undefined}
          rel={external ? 'noopener noreferrer' : undefined}
        >
          <RichText text={link[1]} />
        </a>
      );
    }
    return <Fragment key={i}>{part}</Fragment>;
  })}</>;
}
