import Markdown, { type Options } from 'react-markdown';
import remarkGfm from 'remark-gfm';

export default function ReplyMarkdown(props: Options) {
  return <Markdown {...props} skipHtml remarkPlugins={[remarkGfm, ...(props.remarkPlugins ?? [])]}/>;
}
