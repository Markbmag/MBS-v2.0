import React from 'react';
import ReactECharts from 'echarts-for-react/lib/core';
import * as echarts from 'echarts/core';
import { PieChart, BarChart } from 'echarts/charts';
import { GridComponent, MarkLineComponent, TooltipComponent } from 'echarts/components';
import { SVGRenderer } from 'echarts/renderers';

echarts.use([GridComponent, MarkLineComponent, TooltipComponent, PieChart, BarChart, SVGRenderer]);
const opts = { renderer: 'svg' };
function Plot({option, height}) {
  return <ReactECharts echarts={echarts} option={option} notMerge opts={opts} style={{width:'100%', height}} />;
}

export function QualityPie({data, colors, inner = 0, outer, height, format, labels = false}) {
  const option = {
    color: colors,
    tooltip: {trigger: 'item', renderMode: 'richText', formatter: ({name, value}) => {
      const result = format?.(value, name) ?? value;
      return Array.isArray(result) ? result[1] + ': ' + result[0] : name + ': ' + result;
    }},
    series: [{type: 'pie', radius: [inner, outer], padAngle: labels ? 0 : 4, stillShowZeroSum: false,
      itemStyle: {borderColor: '#fff', borderWidth: labels ? 0 : 3},
      label: {show: labels, formatter: '{c}'}, labelLine: {show: labels}, data}]
  };
  return <Plot option={option} height={height}/>;
}

export function QualityBars({data, category, series, height, max, min = 0, target, stacked, digits, unit = ''}) {
  const option = {
    grid: {top: 28, left: 8, right: target ? 44 : 8, bottom: 4, containLabel: true},
    tooltip: {trigger:'axis', renderMode:'richText'},
    xAxis: {type:'category', data: data.map(row => row[category]), axisLabel:{fontSize:10, interval: stacked ? 0 : 'auto'}},
    yAxis: {type:'value', min, max, minInterval: stacked ? 1 : undefined},
    series: series.map(({key,color,width}, index) => ({
      type:'bar', name:key, stack: stacked ? 'total' : undefined, barMaxWidth:width,
      data:data.map(row => ({value:row[key], itemStyle:{color: typeof color === 'function' ? color(row) : color}})),
      label:{show:index === series.length - 1, position:'top', fontSize:11, formatter:({dataIndex}) => {
        const value = data[dataIndex][stacked ? 'total' : key];
        if (value == null || (stacked && value <= 0)) return '';
        return (digits == null ? String(value) : Number(value).toFixed(digits)) + unit;
      }},
      markLine: target == null ? undefined : {symbol:'none', lineStyle:{color:'#ef4444',type:'dashed'},
        label:{formatter:String(target) + unit}, data:[{yAxis:target}]}
    }))
  };
  return <Plot option={option} height={height}/>;
}
