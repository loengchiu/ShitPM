import { confirmDialog } from "../runtime/tone-bridge.js";

const Tone = Object.assign({}, window.ToneCore, window.ToneWorkbench);
const h = Tone.h;
const React = Tone.React;

const filterFields = [
  { label: "单据编号", key: "单据编号", control: "text", placeholder: "输入单据编号" },
  { label: "业务类型", key: "业务类型", control: "select", options: ["服务采购", "设备维护"] },
  { label: "所属组织", key: "所属组织", control: "select", options: ["南宁片区", "柳州片区"] },
  { label: "当前状态", key: "当前状态", control: "select", options: ["待审核", "已通过", "草稿"] }
];

const initialRows = [
  { id: "YW-20261210-001", 单据编号: "YW-20261210-001", 业务类型: "服务采购", 所属组织: "南宁片区", 当前状态: "待审核", 金额: 12800, 创建时间: "2026-12-10 09:20" },
  { id: "YW-20261210-002", 单据编号: "YW-20261210-002", 业务类型: "设备维护", 所属组织: "柳州片区", 当前状态: "已通过", 金额: 8600, 创建时间: "2026-12-09 16:45" },
  { id: "YW-20261210-003", 单据编号: "YW-20261210-003", 业务类型: "服务采购", 所属组织: "桂林片区", 当前状态: "草稿", 金额: 0, 创建时间: "2026-12-09 11:08" }
];

const stateTone = { 待审核: "warning", 已通过: "success", 草稿: "neutral" };

function FilterBar() {
  const [values, setValues] = React.useState({});
  const setValue = (key, value) => setValues((previous) => Object.assign({}, previous, { [key]: value }));
  return h(
    Tone.ToneCard,
    { "data-mark-scope": "筛选条件" },
    h(Tone.ToneCardHeader, null, h(Tone.ToneCardTitle, null, "筛选条件")),
    h(
      Tone.ToneCardContent,
      null,
      h(
        Tone.ToneFieldGroup,
        { columns: 4 },
        filterFields.map((field) =>
          h(
            "div",
            { key: field.key, "data-field": field.key, "data-field-kind": "input" },
            h(
              Tone.ToneField,
              { label: field.label },
              field.control === "select"
                ? h(Tone.ToneSelect, {
                    value: values[field.key] || "",
                    onValueChange: (next) => setValue(field.key, next),
                    options: field.options.map((option) => ({ value: option, label: option })),
                    placeholder: "全部",
                    locale: "zh"
                  })
                : h(Tone.ToneInput, {
                    value: values[field.key] || "",
                    onChange: (event) => setValue(field.key, event.target.value),
                    placeholder: field.placeholder,
                    locale: "zh"
                  })
            )
          )
        )
      ),
      h(
        "div",
        { style: { display: "flex", justifyContent: "flex-end", gap: "var(--tone-space-2)", marginTop: "var(--tone-space-3)" } },
        h(Tone.ToneButton, { size: "sm", variant: "secondary", "data-operation": "重置" }, "重置"),
        h(Tone.ToneButton, { size: "sm", variant: "primary", "data-operation": "查询" }, "查询")
      )
    )
  );
}

function RecordTable(props) {
  const [rows, setRows] = React.useState(initialRows);
  const [detail, setDetail] = React.useState(null);

  const removeRow = async (row) => {
    const handler = props.ctx && typeof props.ctx.confirmDialog === "function"
      ? props.ctx.confirmDialog
      : confirmDialog;
    const ok = await handler({ title: "确认删除", message: "删除后不可恢复。", confirmText: "删除", tone: "danger" });
    if (!ok) return;
    setRows((previous) => previous.filter((item) => item.id !== row.id));
    if (props.ctx && typeof props.ctx.notify === "function") props.ctx.notify("删除成功", "success");
  };

  const columns = React.useMemo(() => {
    const fields = ["单据编号", "业务类型", "所属组织", "当前状态", "金额", "创建时间"];
    const base = fields.map((field) => ({
      id: field,
      header: h("span", { "data-field": field }, field),
      accessorFn: (row) => row[field],
      size: field === "创建时间" ? 170 : 140,
      align: field === "金额" ? "right" : undefined,
      sortable: true,
      cell: (row, value) =>
        field === "当前状态"
          ? h(
              "span",
              { "data-spm-state": String(value) },
              h(Tone.ToneBadge, { tone: stateTone[value] || "neutral", size: "sm" }, String(value))
            )
          : h(
              "span",
              { "data-field": field },
              field === "金额" ? "¥" + Number(value).toLocaleString("zh-CN", { minimumFractionDigits: 2 }) : String(value)
            )
    }));
    base.push({
      id: "__actions",
      header: "操作",
      align: "right",
      size: 210,
      minSize: 210,
      maxSize: 210,
      sortable: false,
      hideable: false,
      cell: (row) =>
        h(
          "span",
          { "data-row-actions": "", "data-col-actions": "", style: { display: "inline-flex", gap: "var(--tone-space-1)", justifyContent: "flex-end" } },
          h(Tone.ToneButton, { size: "xs", variant: "ghost", "data-operation": "查看", onClick: () => setDetail(row) }, "查看"),
          h(Tone.ToneButton, { size: "xs", variant: "ghost", "data-operation": "编辑", onClick: () => setDetail(row) }, "编辑"),
          h(Tone.ToneButton, { size: "xs", variant: "destructive", "data-operation": "删除", onClick: () => removeRow(row) }, "删除")
        )
    });
    return base;
  }, []);

  return h(
    Tone.ToneCard,
    { "data-mark-scope": "业务单据列表" },
    h(
      Tone.ToneCardHeader,
      null,
      h(Tone.ToneCardTitle, null, "业务单据"),
      h(Tone.ToneCardAction, null, h(Tone.ToneButton, { size: "sm", variant: "secondary", "data-operation": "导出" }, "导出"))
    ),
    h(
      Tone.ToneCardContent,
      null,
      h(Tone.ToneVirtualDataGrid, {
        data: rows,
        columns,
        getRowId: (row) => row.id,
        height: 420,
        rowHeight: 40,
        enableSorting: true,
        enablePinning: true,
        initialPinning: { end: ["__actions"] },
        locale: "zh"
      })
    ),
    h(
      Tone.ToneDialog,
      {
        open: Boolean(detail),
        onClose: () => setDetail(null),
        title: "业务单据详情",
        locale: "zh",
        footer: h(Tone.ToneButton, { size: "sm", variant: "secondary", onClick: () => setDetail(null) }, "关闭")
      },
      detail
        ? h(
            "div",
            { "data-mark-scope": "业务单据详情" },
            h(Tone.ToneDescriptions, {
              columns: 2,
              bordered: false,
              items: Object.keys(detail)
                .filter((key) => key !== "id")
                .map((key) => ({
                  label: key,
                  value:
                    key === "当前状态"
                      ? h(
                          "span",
                          { "data-spm-state": String(detail[key]) },
                          h(Tone.ToneBadge, { tone: stateTone[detail[key]] || "neutral", size: "sm" }, String(detail[key]))
                        )
                      : h("span", { "data-field": key }, String(detail[key]))
                }))
            })
          )
        : null
    )
  );
}

function HomePage(props) {
  return h(
    "div",
    { style: { display: "flex", flexDirection: "column", gap: "var(--tone-space-4)" } },
    h(FilterBar),
    h(RecordTable, { ctx: props.ctx })
  );
}

export function mount(root, ctx) {
  const reactRoot = Tone.mount(root, h(HomePage, { ctx: ctx || {} }));
  return () => reactRoot.unmount();
}

export default { mount };
