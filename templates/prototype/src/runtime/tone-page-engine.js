/**
 * Tone 标准页运行时（零构建，React 通过 ToneCore 提供）。
 *
 * 只服务三类标准页：standard_ledger / standard_detail / standard_form。
 * 所有业务锚点、字段名、状态与操作名都从 pageSpec / pageMeta 入参读取，
 * 引擎本身不内嵌业务词或静态锚点字面量。
 */

import { confirmDialog } from "./tone-bridge.js";

const STANDARD_KINDS = new Set(["standard_ledger", "standard_detail", "standard_form"]);

function toneApi() {
  const core = window.ToneCore;
  const workbench = window.ToneWorkbench;
  if (!core) throw new Error("ToneCore 未加载：请先引入 tone-core.js");
  return workbench ? Object.assign({}, core, workbench) : core;
}

const Tone = toneApi();
const React = Tone.React;
const h = React.createElement;
const { useState, useMemo, useCallback } = React;

const ACTION_COLUMN_WIDTH = 210;
const MAX_ROW_ACTIONS = 3;

function text(value) {
  return value === undefined || value === null || value === "" ? "—" : String(value);
}

function money(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return text(value);
  return "¥" + number.toLocaleString("zh-CN", { minimumFractionDigits: 2 });
}

function optionsOf(options) {
  return (Array.isArray(options) ? options : []).map((option) => {
    if (option && typeof option === "object") {
      return { value: String(option.value), label: String(option.label || option.value) };
    }
    return { value: String(option), label: String(option) };
  });
}

function spmId(meta, suffix) {
  const base = String((meta && meta.page_key) || "page");
  return suffix ? base + "." + suffix : base;
}

function scopeOf(spec, meta, fallback) {
  const scopes = meta && meta.anchors && Array.isArray(meta.anchors.scopes) ? meta.anchors.scopes : [];
  return String((spec && spec.filterScope) || scopes[0] || fallback || "业务内容");
}

function buttonVariant(action) {
  if (!action) return "secondary";
  if (action.tone === "danger") return "destructive";
  if (action.primary || action.tone === "primary") {
    return typeof Tone.getPrimaryButtonVariant === "function"
      ? Tone.getPrimaryButtonVariant()
      : "primary";
  }
  return "secondary";
}

function useOperationRunner(ctx, meta) {
  return useCallback(
    async (action) => {
      if (!action) return;
      if (action.confirm) {
        const message = action.confirmMessage || "确认执行「" + action.name + "」？";
        const handler = ctx && typeof ctx.confirmDialog === "function" ? ctx.confirmDialog : confirmDialog;
        const confirmed = await handler({ title: action.name, message, confirmText: action.name, tone: action.tone });
        if (!confirmed) return;
      }
      if (typeof action.onExecute === "function") await action.onExecute();
      if (action.successMessage && ctx && typeof ctx.notify === "function") {
        ctx.notify(action.successMessage, "success");
      }
      if (action.navigate) {
        const path = meta && meta[action.navigate + "_path"];
        if (path && ctx && typeof ctx.navigate === "function") {
          await ctx.navigate(path);
        }
      }
    },
    [ctx, meta]
  );
}

function OperationButtons(props) {
  const actions = Array.isArray(props.actions) ? props.actions : [];
  if (!actions.length) return null;
  return h(
    React.Fragment,
    null,
    actions.map((action, index) =>
      h(
        Tone.ToneButton,
        {
          key: action.name || index,
          size: props.size || "sm",
          variant: buttonVariant(action),
          "data-operation": action.name,
          onClick: () => props.onAction(action)
        },
        action.name
      )
    )
  );
}

function FilterCard(props) {
  const spec = props.spec;
  const meta = props.meta;
  const onAction = props.onAction;
  const filters = Array.isArray(spec.filters) ? spec.filters : [];
  const filterActions = (spec.pageActions || []).filter((action) => action.scope === "filter");
  const [values, setValues] = useState({});
  if (!filters.length && !filterActions.length) return null;

  function control(filter) {
    const value = values[filter.key] === undefined ? "" : values[filter.key];
    const setValue = (next) => setValues((previous) => Object.assign({}, previous, { [filter.key]: next }));
    if (filter.control === "select") {
      return h(Tone.ToneSelect, {
        value: value,
        onValueChange: setValue,
        options: optionsOf(filter.options),
        placeholder: filter.placeholder || "请选择",
        locale: "zh"
      });
    }
    if (filter.control === "date") {
      return h(Tone.ToneDatePicker, {
        value: value,
        onChange: setValue,
        placeholder: filter.placeholder || "请选择日期",
        locale: "zh"
      });
    }
    return h(Tone.ToneInput, {
      value: value,
      onChange: (event) => setValue(event.target.value),
      placeholder: filter.placeholder || "请输入" + filter.label,
      locale: "zh"
    });
  }

  return h(
    Tone.ToneCard,
    { "data-mark-scope": scopeOf(spec, meta, "筛选条件"), "data-spm-id": spmId(meta, "filter") },
    h(Tone.ToneCardHeader, null, h(Tone.ToneCardTitle, null, "筛选条件")),
    h(
      Tone.ToneCardContent,
      null,
      h(
        Tone.ToneFieldGroup,
        { columns: 3 },
        filters.map((filter, index) =>
          h(
            "div",
            {
              key: filter.key || index,
              "data-field": filter.key,
              "data-field-kind": "input",
              "data-spm-id": spmId(meta, "filter." + (filter.key || index))
            },
            h(Tone.ToneField, { label: filter.label }, control(filter))
          )
        )
      ),
      filterActions.length
        ? h(
            "div",
            { className: "tpe-inline", style: { justifyContent: "flex-end", marginTop: "var(--tone-space-3)" } },
            h(OperationButtons, { actions: filterActions, onAction })
          )
        : null
    )
  );
}

function RowActions(props) {
  const actions = Array.isArray(props.actions) ? props.actions : [];
  const row = props.row;
  if (!actions.length) return h("span", { className: "tpe-note" }, "—");
  const hasOverflow = actions.length > MAX_ROW_ACTIONS;
  const visible = hasOverflow ? actions.slice(0, MAX_ROW_ACTIONS - 1) : actions;
  const overflow = hasOverflow ? actions.slice(MAX_ROW_ACTIONS - 1) : [];
  return h(
    "span",
    {
      "data-row-actions": "",
      "data-col-actions": "",
      "data-spm-id": props.spmId,
      style: { display: "inline-flex", alignItems: "center", gap: "var(--tone-space-1)", justifyContent: "flex-end" }
    },
    visible.map((action, index) =>
      h(
        Tone.ToneButton,
        {
          key: action.name || index,
          size: "xs",
          variant: buttonVariant(action),
          "data-operation": action.name,
          onClick: (event) => {
            event.stopPropagation();
            props.onAction(action, row);
          }
        },
        action.name
      )
    ),
    overflow.length
      ? h(
          Tone.ToneDropdownMenu,
          {
            align: "end",
            locale: "zh",
            trigger: h(Tone.ToneButton, { size: "xs", variant: "ghost" }, "更多"),
            items: overflow.map((action) => ({
              id: action.name,
              label: action.name,
              destructive: action.tone === "danger",
              onSelect: () => props.onAction(action, row)
            }))
          }
        )
      : null
  );
}

function LedgerView(props) {
  const spec = props.spec;
  const meta = props.meta;
  const onAction = props.onAction;
  const columnsSpec = Array.isArray(spec.columns) ? spec.columns : [];
  const rows = Array.isArray(spec.rows) ? spec.rows.map((row, index) => Object.assign({ id: "row-" + (index + 1) }, row)) : [];
  const rowActions = Array.isArray(spec.rowActions) ? spec.rowActions : [];
  const sectionActions = (spec.sectionActions || []).concat(
    (spec.pageActions || []).filter((action) => action.scope === "section")
  );
  const pageActions = (spec.pageActions || []).filter((action) => action.scope !== "filter" && action.scope !== "section");
  const tableScope = String(spec.tableScope || spec.title || scopeOf(spec, meta, "业务列表"));

  const columns = useMemo(() => {
    const next = columnsSpec.map((column) => ({
      id: column.field,
      header: h("span", { "data-field": column.field }, column.label),
      accessorFn: (row) => row[column.field],
      size: Number(column.width) > 0 ? Number(column.width) : 150,
      minSize: 96,
      align: column.align,
      sortable: column.sortable !== false,
      filterable: Boolean(column.filter),
      filterOptions: column.filter
        ? Array.from(new Set(rows.map((row) => text(row[column.field])).filter((value) => value !== "—"))).map((value) => ({ value, label: value }))
        : undefined,
      cell: (row, value) =>
        column.state
          ? h(
              "span",
              { "data-spm-state": text(value) },
              h(Tone.ToneBadge, { tone: column.tone || "neutral", size: "sm" }, text(value))
            )
          : h(
              "span",
              { "data-field": column.field },
              column.numeric ? money(value) : text(value)
            )
    }));
    if (rowActions.length) {
      next.push({
        id: "__actions",
        header: "操作",
        align: "right",
        size: ACTION_COLUMN_WIDTH,
        minSize: ACTION_COLUMN_WIDTH,
        maxSize: ACTION_COLUMN_WIDTH,
        sortable: false,
        filterable: false,
        hideable: false,
        cell: (row) =>
          h(RowActions, {
            actions: rowActions,
            row,
            spmId: spmId(meta, "row-action." + row.id),
            onAction
          })
      });
    }
    return next;
  }, [columnsSpec, rows, rowActions, meta, onAction]);

  const grid = h(Tone.ToneVirtualDataGrid, {
    data: rows,
    columns,
    getRowId: (row) => row.id,
    height: Number(spec.gridHeight) > 0 ? Number(spec.gridHeight) : 460,
    rowHeight: 40,
    enableFiltering: true,
    enableColumnFilters: true,
    enableSorting: true,
    enablePinning: true,
    enableColumnVisibility: true,
    initialPinning: rowActions.length ? { end: ["__actions"] } : undefined,
    searchPlaceholder: spec.searchPlaceholder || "搜索",
    emptyTitle: spec.emptyTitle || "没有符合条件的记录",
    locale: "zh"
  });

  return h(
    "div",
    { className: "tpe-stack", "data-spm-id": spmId(meta) },
    h(FilterCard, { spec, meta, onAction }),
    h(
      Tone.ToneCard,
      { "data-mark-scope": tableScope, "data-spm-id": spmId(meta, "table") },
      h(
        Tone.ToneCardHeader,
        null,
        h(Tone.ToneCardTitle, null, spec.title || "业务列表"),
        sectionActions.length || pageActions.length
          ? h(
              Tone.ToneCardAction,
              null,
              h(OperationButtons, { actions: pageActions.concat(sectionActions), onAction })
            )
          : null
      ),
      h(Tone.ToneCardContent, null, grid)
    )
  );
}

function DetailView(props) {
  const spec = props.spec;
  const meta = props.meta;
  const onAction = props.onAction;
  const sections = Array.isArray(spec.sections) ? spec.sections : [];
  const operations = Array.isArray(spec.operations) ? spec.operations : [];

  return h(
    "div",
    { className: "tpe-stack", "data-spm-id": spmId(meta) },
    sections.map((section, index) =>
      h(
        Tone.ToneCard,
        {
          key: section.title || index,
          "data-mark-scope": section.title || scopeOf(spec, meta, "详情"),
          "data-spm-id": spmId(meta, "section." + (index + 1))
        },
        h(Tone.ToneCardHeader, null, h(Tone.ToneCardTitle, null, section.title || "详情")),
        h(
          Tone.ToneCardContent,
          null,
          h(Tone.ToneDescriptions, {
            columns: 3,
            bordered: false,
            items: (section.fields || []).map((field) => ({
              label: field.label,
              value: field.state
                ? h(
                    "span",
                    { "data-spm-state": text(field.state) },
                    h(Tone.ToneBadge, { tone: field.tone || "neutral", size: "sm" }, text(field.state))
                  )
                : h("span", { "data-field": field.label }, field.numeric ? money(field.value) : text(field.value))
            }))
          })
        )
      )
    ),
    operations.length
      ? h(
          Tone.ToneCard,
          { "data-mark-scope": "业务操作", "data-spm-id": spmId(meta, "operations") },
          h(Tone.ToneCardHeader, null, h(Tone.ToneCardTitle, null, "业务操作")),
          h(
            Tone.ToneCardContent,
            null,
            h("div", { className: "tpe-inline" }, h(OperationButtons, { actions: operations, onAction }))
          )
        )
      : null
  );
}

function FormView(props) {
  const spec = props.spec;
  const meta = props.meta;
  const onAction = props.onAction;
  const sections = Array.isArray(spec.sections) ? spec.sections : [];
  const operations = Array.isArray(spec.operations) ? spec.operations : [];
  const initial = useMemo(() => {
    const values = {};
    sections.forEach((section) => {
      (section.fields || []).forEach((field) => {
        if (field.name) values[field.name] = field.defaultValue !== undefined ? field.defaultValue : "";
      });
    });
    return values;
  }, [sections]);
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState({});

  const setValue = useCallback((name, value) => {
    setValues((previous) => Object.assign({}, previous, { [name]: value }));
    setErrors((previous) => {
      if (!previous[name]) return previous;
      const next = Object.assign({}, previous);
      delete next[name];
      return next;
    });
  }, []);

  const run = useCallback(
    (action) => {
      if (action && action.submit) {
        const nextErrors = {};
        sections.forEach((section) => {
          (section.fields || []).forEach((field) => {
            if (!field.required) return;
            const value = values[field.name];
            if (String(value === undefined || value === null ? "" : value).trim()) return;
            nextErrors[field.name] = field.errorMessage || "请填写" + field.label;
          });
        });
        setErrors(nextErrors);
        if (Object.keys(nextErrors).length) return;
      }
      onAction(action);
    },
    [sections, values, onAction]
  );

  function control(field) {
    const value = values[field.name];
    const error = Boolean(errors[field.name]);
    switch (field.control) {
      case "select":
        return h(Tone.ToneSelect, {
          value: value ?? "",
          onValueChange: (next) => setValue(field.name, next),
          options: optionsOf(field.options),
          placeholder: field.placeholder || "请选择",
          error,
          locale: "zh"
        });
      case "date":
        return h(Tone.ToneDatePicker, {
          value: value ?? "",
          onChange: (next) => setValue(field.name, next),
          placeholder: field.placeholder || "请选择日期",
          error,
          locale: "zh"
        });
      case "switch":
        return h(Tone.ToneSwitch, {
          checked: Boolean(value),
          onCheckedChange: (next) => setValue(field.name, next),
          locale: "zh"
        });
      case "radio":
        return h(Tone.ToneRadioGroup, {
          value: value ?? "",
          onValueChange: (next) => setValue(field.name, next),
          options: optionsOf(field.options),
          locale: "zh"
        });
      case "slider": {
        const parsed = value !== undefined && value !== null && value !== "" ? Number(value) : NaN;
        const minNum = Number(field.min);
        const sliderValue = Number.isFinite(parsed) ? parsed : (Number.isFinite(minNum) ? minNum : 0);
        return h(Tone.ToneSlider, {
          value: sliderValue,
          min: field.min,
          max: field.max,
          step: field.step,
          onValueChange: (next) => setValue(field.name, next),
          locale: "zh"
        });
      }
      case "readonly":
        return h("span", { style: { color: "var(--tone-ink-secondary)" } }, text(value));
      default:
        return h(Tone.ToneInput, {
          value: value ?? "",
          onChange: (event) => setValue(field.name, event.target.value),
          placeholder: field.placeholder || "请输入" + field.label,
          error,
          locale: "zh"
        });
    }
  }

  return h(
    "div",
    { className: "tpe-stack", "data-spm-id": spmId(meta) },
    sections.map((section, index) =>
      h(
        Tone.ToneCard,
        {
          key: section.title || index,
          "data-mark-scope": section.title || scopeOf(spec, meta, "表单"),
          "data-spm-id": spmId(meta, "form." + (index + 1))
        },
        h(Tone.ToneCardHeader, null, h(Tone.ToneCardTitle, null, section.title || "录入")),
        h(
          Tone.ToneCardContent,
          null,
          h(
            Tone.ToneFieldGroup,
            { columns: 2 },
            (section.fields || []).map((field, fieldIndex) =>
              h(
                "div",
                {
                  key: field.name || fieldIndex,
                  "data-field": field.name || field.label,
                  "data-field-kind": field.control === "readonly" ? undefined : "input",
                  "data-spm-id": spmId(meta, "field." + (field.name || fieldIndex))
                },
                h(
                  Tone.ToneField,
                  {
                    label: field.label,
                    required: Boolean(field.required),
                    hint: field.hint,
                    error: errors[field.name]
                  },
                  control(field)
                )
              )
            )
          )
        )
      )
    ),
    operations.length
      ? h(
          "div",
          { className: "tpe-inline", style: { justifyContent: "flex-end" }, "data-spm-id": spmId(meta, "actions") },
          h(OperationButtons, { actions: operations, onAction: run })
        )
      : null
  );
}

function EnginePage(props) {
  const kind = props.spec && props.spec.kind;
  const onAction = useOperationRunner(props.ctx, props.meta);
  if (!STANDARD_KINDS.has(kind)) {
    return h(Tone.ToneEmptyState, {
      title: "该页面类型不属于标准页引擎",
      description: String(kind || "缺少页面类型")
    });
  }
  if (kind === "standard_ledger") return h(LedgerView, { spec: props.spec, meta: props.meta, onAction });
  if (kind === "standard_detail") return h(DetailView, { spec: props.spec, meta: props.meta, onAction });
  return h(FormView, { spec: props.spec, meta: props.meta, onAction });
}

export function mountStandardPage(root, ctx, pageSpec, pageMeta) {
  if (!root) throw new Error("mountStandardPage 缺少挂载容器");
  const spec = pageSpec || {};
  const meta = pageMeta || {};
  if (!STANDARD_KINDS.has(spec.kind)) {
    throw new Error("mountStandardPage 只支持 standard_ledger / standard_detail / standard_form");
  }
  const content = h(EnginePage, { spec, meta, ctx: ctx || {} });
  const element = Tone.ToneMotionRoot ? h(Tone.ToneMotionRoot, null, content) : content;
  const reactRoot = Tone.mount(root, element);
  return () => reactRoot.unmount();
}

export default { mountStandardPage };
