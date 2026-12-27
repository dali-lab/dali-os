type MdNode = { type: string; value?: string; children?: MdNode[]; data?: Record<string, unknown> };

const NOTE = /^Note:\s*$/;

function isNoteLead(node: MdNode | undefined): boolean {
  return node?.type === "strong" && NOTE.test(node.children?.map((c) => c.value ?? "").join("") ?? "");
}

function mark(node: MdNode): void {
  if (node.type === "blockquote") {
    const paragraph = node.children?.[0];
    if (paragraph?.type === "paragraph" && isNoteLead(paragraph.children?.[0])) {
      paragraph.children = paragraph.children!.slice(1);
      const next = paragraph.children[0];
      if (next?.type === "text" && next.value) next.value = next.value.replace(/^\s+/, "");
      node.data = { ...node.data, hProperties: { "data-callout": "note" } };
    }
  }
  node.children?.forEach(mark);
}

export function remarkDocsCallout() {
  return (tree: MdNode) => mark(tree);
}

function dropComments(node: MdNode): void {
  if (node.children) {
    node.children = node.children.filter((c) => !(c.type === "html" && /^\s*<!--[\s\S]*-->\s*$/.test(c.value ?? "")));
    node.children.forEach(dropComments);
  }
}

export function remarkDropHtmlComments() {
  return (tree: MdNode) => dropComments(tree);
}
