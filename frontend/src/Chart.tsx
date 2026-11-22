import { useEffect, useMemo, useRef } from "react";
import * as echarts from "echarts/core";
import { BarChart } from "echarts/charts";
import { GridComponent, TooltipComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import { money, type Dashboard } from "./api";

echarts.use([BarChart, GridComponent, TooltipComponent, CanvasRenderer]);

type Department = Dashboard["departments"][number];
type TooltipPoint = { dataIndex: number };

const axisNumber = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });
const compactNumber = new Intl.NumberFormat("zh-CN", { notation: "compact", maximumFractionDigits: 1 });
const wholeNumber = new Intl.NumberFormat("zh-CN");
const numericFont = '"Cascadia Mono", Consolas, "Courier New", monospace';
const axisMargins = { left: 42, right: 10 };
const axisWidth = axisMargins.left + axisMargins.right;

export default function Chart({ data }: { data: Department[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const sorted = useMemo(
    () => [...data].sort((a, b) => Number(b.total_budget) - Number(a.total_budget)),
    [data],
  );
  const labelLength = Math.max(...sorted.map(item => money(item.total_budget).length));
  const minWidth = axisWidth + sorted.length * Math.max(68, labelLength * 8 + 20);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const styles = getComputedStyle(element);
    const brand = styles.getPropertyValue("--brand").trim() || "#465FFF";
    const brandHover = styles.getPropertyValue("--brand-hover").trim() || "#3641F5";
    const gridColor = styles.getPropertyValue("--line").trim() || "#E4E7EC";
    const mutedColor = styles.getPropertyValue("--muted").trim() || "#667085";
    const textColor = styles.color || "#101828";
    const motion = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const fill = new echarts.graphic.LinearGradient(0, 0, 0, 1,
      [{ offset: 0, color: brand }, { offset: 1, color: "#7C8CFF" }]);
    const hoverFill = new echarts.graphic.LinearGradient(0, 0, 0, 1,
      [{ offset: 0, color: brandHover }, { offset: 1, color: "#7C8CFF" }]);
    const chart = echarts.init(element);
    const resize = () => {
      chart.resize();
      chart.setOption({
        xAxis: {
          axisLabel: {
            fontSize: element.clientWidth < 365 ? 11 : 12,
            width: Math.max(50, (element.clientWidth - axisWidth) / sorted.length - 4),
          },
        },
      });
    };
    chart.setOption({
      animation: false,
      textStyle: { fontFamily: styles.fontFamily },
      grid: { top: 36, bottom: 35, ...axisMargins },
      tooltip: {
        trigger: "axis",
        renderMode: "richText",
        confine: true,
        transitionDuration: motion ? 0.2 : 0,
        backgroundColor: "#FFFFFF",
        borderColor: gridColor,
        borderWidth: 1,
        borderRadius: 12,
        shadowBlur: 20,
        shadowOffsetY: 6,
        shadowColor: "rgba(16, 24, 40, .12)",
        padding: [11, 14],
        textStyle: { color: textColor },
        axisPointer: { type: "shadow", shadowStyle: { color: "rgba(70, 95, 255, .04)" } },
        formatter: (points: TooltipPoint[]) => {
          const item = sorted[points[0]?.dataIndex];
          if (!item) return "";
          const name = item.name.replaceAll("{", "｛").replaceAll("}", "｝").replace(/\s+/g, " ");
          const title = name.match(/.{1,18}/gu)?.join("\n") ?? "";
          return `${title}\n经费  ${money(item.total_budget)} 万元\n项目  ${wholeNumber.format(item.project_count)} 项`;
        },
      },
      xAxis: {
        type: "category",
        data: sorted.map(item => item.name),
        axisTick: { show: false },
        axisLine: { lineStyle: { color: gridColor } },
        axisLabel: { color: mutedColor, fontSize: 12, interval: 0, overflow: "truncate", margin: 14 },
      },
      yAxis: {
        type: "value",
        min: 0,
        minInterval: 0.01,
        boundaryGap: [0, "27%"],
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
        data: sorted.map(item => Number(item.total_budget)),
        barMaxWidth: 54,
        showBackground: true,
        backgroundStyle: { color: "#F1F5F9", borderRadius: [8, 8, 0, 0] },
        itemStyle: { color: fill, borderRadius: [8, 8, 0, 0] },
        emphasis: { itemStyle: { color: hoverFill, shadowBlur: 13, shadowColor: "rgba(70, 95, 255, .28)" } },
        label: {
          show: true,
          position: "top",
          distance: 7,
          formatter: ({ dataIndex }: TooltipPoint) => {
            const item = sorted[dataIndex];
            return `{budget|${money(item.total_budget)}万}\n{projects|${wholeNumber.format(item.project_count)}项}`;
          },
          rich: {
            budget: { color: textColor, fontFamily: numericFont, fontSize: 13, fontWeight: 700, lineHeight: 18 },
            projects: { color: mutedColor, fontFamily: numericFont, fontSize: 11, fontWeight: 500, lineHeight: 14 },
          },
        },
      }],
    });
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    return () => {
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
        <tbody>{sorted.map(item => (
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
