import { useEffect, useMemo, useRef } from "react";
import * as echarts from "echarts/core";
import { BarChart } from "echarts/charts";
import { GridComponent, TooltipComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import { money, type Dashboard } from "./api";

echarts.use([BarChart, GridComponent, TooltipComponent, CanvasRenderer]);

type DepartmentStat = Dashboard["departments"][number];
type TooltipPoint = { dataIndex: number };

const axisNumber = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });
const compactNumber = new Intl.NumberFormat("zh-CN", { notation: "compact", maximumFractionDigits: 1 });
const wholeNumber = new Intl.NumberFormat("zh-CN");
const numericFont = '"Cascadia Mono", Consolas, "Courier New", monospace';
const axisMargins = { left: 44, right: 12 };
const axisWidth = axisMargins.left + axisMargins.right;

export default function Chart({
  data,
  onSelectDepartment,
}: {
  data: DepartmentStat[];
  onSelectDepartment?: (departmentName: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const onSelectRef = useRef(onSelectDepartment);
  onSelectRef.current = onSelectDepartment;

  const sorted = useMemo(
    () => [...data].sort((a, b) => Number(b.total_budget) - Number(a.total_budget)),
    [data],
  );
  const labelLength = Math.max(4, ...sorted.map((item) => money(item.total_budget).length));
  const minWidth = axisWidth + Math.max(1, sorted.length) * Math.max(72, labelLength * 8 + 22);

  useEffect(() => {
    const element = ref.current;
    if (!element || !sorted.length) return;
    const styles = getComputedStyle(element);
    const brand = styles.getPropertyValue("--brand").trim() || "#3366FF";
    const brandHover = styles.getPropertyValue("--brand-hover").trim() || "#2553E8";
    const mutedColor = styles.getPropertyValue("--muted").trim() || "#64748B";
    const textColor = styles.color || "#0F172A";
    const gridColor = "#E6ECF5";
    const motion = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const fill = new echarts.graphic.LinearGradient(0, 0, 0, 1, [
      { offset: 0, color: brand },
      { offset: 1, color: "#7AA8FF" },
    ]);
    const hoverFill = new echarts.graphic.LinearGradient(0, 0, 0, 1, [
      { offset: 0, color: brandHover },
      { offset: 1, color: "#5C95FF" },
    ]);
    const chart = echarts.init(element);
    const resize = () => {
      chart.resize();
      chart.setOption({
        xAxis: {
          axisLabel: {
            fontSize: element.clientWidth < 365 ? 11 : 12,
            width: Math.max(52, (element.clientWidth - axisWidth) / sorted.length - 6),
          },
        },
      });
    };
    const interactive = Boolean(onSelectRef.current);
    chart.setOption({
      animation: motion,
      animationDuration: motion ? 560 : 0,
      animationEasing: "cubicOut",
      animationDelay: motion ? (idx: number) => idx * 45 : 0,
      textStyle: { fontFamily: styles.fontFamily },
      grid: { top: 40, bottom: 36, ...axisMargins },
      tooltip: {
        trigger: "axis",
        renderMode: "richText",
        confine: true,
        transitionDuration: motion ? 0.18 : 0,
        backgroundColor: "rgba(255, 255, 255, 0.96)",
        borderColor: "#DCE5F2",
        borderWidth: 1,
        borderRadius: 14,
        shadowBlur: 24,
        shadowOffsetY: 8,
        shadowColor: "rgba(15, 23, 42, .12)",
        padding: [12, 15],
        textStyle: { color: textColor, fontSize: 12.5, lineHeight: 20 },
        axisPointer: {
          type: "shadow",
          shadowStyle: { color: "rgba(51, 102, 255, .045)" },
        },
        formatter: (points: TooltipPoint[]) => {
          const item = sorted[points[0]?.dataIndex];
          if (!item) return "";
          const name = item.name.replaceAll("{", "｛").replaceAll("}", "｝").replace(/\s+/g, " ");
          const title = name.match(/.{1,18}/gu)?.join("\n") ?? "";
          const hint = onSelectRef.current ? "\n点击柱条查看部门项目" : "";
          return `${title}\n经费  ${money(item.total_budget)} 万元\n项目  ${wholeNumber.format(item.project_count)} 项${hint}`;
        },
      },
      xAxis: {
        type: "category",
        data: sorted.map((item) => item.name),
        axisTick: { show: false },
        axisLine: { lineStyle: { color: gridColor } },
        axisLabel: { color: mutedColor, fontSize: 12, interval: 0, overflow: "truncate", margin: 14 },
      },
      yAxis: {
        type: "value",
        min: 0,
        minInterval: 0.01,
        boundaryGap: [0, "28%"],
        splitNumber: 4,
        axisLabel: {
          color: mutedColor,
          fontSize: 11,
          formatter: (value: number) => (value >= 100000 ? compactNumber : axisNumber).format(value),
        },
        splitLine: { lineStyle: { color: gridColor, type: "dashed" } },
      },
      series: [{
        name: "项目经费",
        type: "bar",
        cursor: interactive ? "pointer" : "default",
        data: sorted.map((item) => Number(item.total_budget)),
        barMaxWidth: 50,
        showBackground: true,
        backgroundStyle: { color: "#F1F5FA", borderRadius: [10, 10, 0, 0] },
        itemStyle: { color: fill, borderRadius: [10, 10, 0, 0] },
        emphasis: {
          itemStyle: {
            color: hoverFill,
            shadowBlur: 18,
            shadowOffsetY: 4,
            shadowColor: "rgba(51, 102, 255, .28)",
          },
        },
        label: {
          show: true,
          position: "top",
          distance: 8,
          formatter: ({ dataIndex }: TooltipPoint) => {
            const item = sorted[dataIndex];
            return `{budget|${money(item.total_budget)}万}\n{projects|${wholeNumber.format(item.project_count)}项}`;
          },
          rich: {
            budget: { color: textColor, fontFamily: numericFont, fontSize: 12.5, fontWeight: 700, lineHeight: 18 },
            projects: { color: mutedColor, fontFamily: numericFont, fontSize: 11, fontWeight: 500, lineHeight: 14 },
          },
        },
      }],
    });
    const handleClick = (params: { dataIndex?: number }) => {
      if (typeof params.dataIndex !== "number") return;
      const item = sorted[params.dataIndex];
      if (item && onSelectRef.current) onSelectRef.current(item.name);
    };
    chart.on("click", handleClick);
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    return () => {
      chart.off("click", handleClick);
      observer.disconnect();
      chart.dispose();
    };
  }, [sorted]);

  return (
    <>
      <div className="overview-chart-scroll" role="group" aria-label="各部门经费分布图，可横向滚动" tabIndex={0}>
        <div ref={ref} className="overview-chart" style={{ minWidth }} aria-hidden="true" />
      </div>
      <table className="overview-sr-only">
        <caption>各部门经费与项目数</caption>
        <thead><tr><th scope="col">部门</th><th scope="col">经费（万元）</th><th scope="col">项目数</th></tr></thead>
        <tbody>{sorted.map((item) => (
          <tr key={item.name}>
            <th scope="row">{item.name}</th>
            <td>{money(item.total_budget)}</td>
            <td>{item.project_count}</td>
          </tr>
        ))}</tbody>
      </table>
    </>
  );
}
