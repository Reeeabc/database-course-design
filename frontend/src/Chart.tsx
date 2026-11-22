import { useEffect, useRef } from "react";
import * as echarts from "echarts/core";
import { BarChart } from "echarts/charts";
import { GridComponent, TooltipComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import { money, type Dashboard } from "./api";

echarts.use([BarChart, GridComponent, TooltipComponent, CanvasRenderer]);

type Department = Dashboard["departments"][number];
type TooltipPoint = { dataIndex: number };

export default function Chart({ data }: { data: Department[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const sorted = [...data].sort(
    (a, b) => Number(b.total_budget) - Number(a.total_budget),
  );
  const totalBudget = sorted.reduce((sum, item) => sum + Number(item.total_budget), 0);
  const totalProjects = sorted.reduce((sum, item) => sum + item.project_count, 0);

  useEffect(() => {
    if (!ref.current || !sorted.length) return;
    const chart = echarts.init(ref.current);
    chart.setOption({
      animation: false,
      grid: { top: 6, right: 28, bottom: 26, left: 112 },
      tooltip: {
        trigger: "axis",
        renderMode: "richText",
        axisPointer: { type: "shadow" },
        formatter: (points: TooltipPoint[]) => {
          const item = sorted[points[0]?.dataIndex];
          if (!item) return "";
          const budgetShare = totalBudget ? Number(item.total_budget) / totalBudget * 100 : 0;
          const projectShare = totalProjects ? item.project_count / totalProjects * 100 : 0;
          return `${item.name}\n经费：${money(item.total_budget)} 万元（${budgetShare.toFixed(1)}%）\n项目：${item.project_count} 项（${projectShare.toFixed(1)}%）`;
        },
      },
      xAxis: {
        type: "value",
        min: 0,
        max: 100,
        interval: 25,
        axisLabel: { color: "#71717a", fontSize: 11, formatter: "{value}%" },
        splitLine: { lineStyle: { color: "#e4e4e7", type: "dashed" } },
      },
      yAxis: {
        type: "category",
        inverse: true,
        data: sorted.map((item) => item.name),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: "#52525b", width: 100, overflow: "truncate" },
      },
      series: [
        {
          name: "经费占比",
          type: "bar",
          data: sorted.map((item) => totalBudget ? Number(item.total_budget) / totalBudget * 100 : 0),
          barWidth: 7,
          itemStyle: { color: "#2563eb", borderRadius: [0, 4, 4, 0] },
        },
        {
          name: "项目占比",
          type: "bar",
          data: sorted.map((item) => totalProjects ? item.project_count / totalProjects * 100 : 0),
          barWidth: 7,
          itemStyle: { color: "#a1a1aa", borderRadius: [0, 4, 4, 0] },
        },
      ],
    });
    const resize = () => chart.resize();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    observer?.observe(ref.current);
    window.addEventListener("resize", resize);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", resize);
      chart.dispose();
    };
  }, [data]);

  return (
    <>
      <div
        ref={ref}
        className="overview-chart"
        role="img"
        aria-label="各部门经费和项目数量占比对比，完整数据见下表"
        style={{ height: Math.max(230, sorted.length * 42 + 34) }}
      />
      <table className="overview-sr-only">
        <caption>各部门经费和项目数量占比</caption>
        <thead><tr><th>部门</th><th>经费</th><th>经费占比</th><th>项目数</th><th>项目占比</th></tr></thead>
        <tbody>{sorted.map((item) => (
          <tr key={item.name}>
            <td>{item.name}</td>
            <td>{money(item.total_budget)} 万元</td>
            <td>{totalBudget ? (Number(item.total_budget) / totalBudget * 100).toFixed(1) : "0.0"}%</td>
            <td>{item.project_count} 项</td>
            <td>{totalProjects ? (item.project_count / totalProjects * 100).toFixed(1) : "0.0"}%</td>
          </tr>
        ))}</tbody>
      </table>
    </>
  );
}
