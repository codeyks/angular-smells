const { parse } = require("@babel/parser");
const code = `
@Component({selector:'app-header', template: \`<div>{{ x() }}</div>\`, templateUrl: './a.html'})
export class HeaderComponent {
  user = this.appService?.getUser();
  constructor(private readonly appService: AppService) {}
  private items = inject(ItemService);
  account = input.required<Account>({ alias: 'acct' });
  name = model<string>('');
  @Input({ transform: (v: Account) => v }) legacy!: Account;
}
`;
const ast = parse(code, {
  sourceType: "module",
  plugins: ["typescript", "decorators-legacy", "classProperties"],
});
console.log(ast.program.body.map((n) => n.type));
const clsNode = ast.program.body.find((n) => n.type === "ExportNamedDeclaration");
const cls = clsNode && clsNode.declaration;
const summarize = (node, depth = 0) => {
  if (!node || typeof node !== "object") return node;
  if (depth > 6) return node.type || typeof node;
  if (Array.isArray(node)) return node.map((n) => summarize(n, depth + 1));
  const out = { type: node.type };
  for (const k of Object.keys(node)) {
    if (["loc", "start", "end", "range", "extra", "leadingComments", "trailingComments", "innerComments"].includes(k)) continue;
    if (k === "type") continue;
    const v = node[k];
    if (v && typeof v === "object") out[k] = summarize(v, depth + 1);
    else out[k] = v;
  }
  return out;
};
console.log(JSON.stringify(summarize(cls), null, 2));
