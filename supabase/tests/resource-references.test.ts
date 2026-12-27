// @vitest-environment node
import { expect, it } from "vitest";
import { referencesResource, validateQuestionCandidates, type CandidatePart } from "../functions/_shared/question-contract-validator";

function check(question_text:string, local: Partial<CandidatePart>={}, sharedResources:unknown=[]){
  return validateQuestionCandidates([{
    question_number: "18", question_type: "short_answer", question_text, marks: 3, correct_answer:"3", ...local
  }], {sharedResources}).defects.filter(d=>["missing_required_resource","invalid_resource"].includes(d.code));
}

const missing = [expect.objectContaining({ code:"missing_required_resource" })];
const chart={ type: "line_chart", datasets:[{label:"Count",data:[{x:1,y:4},{x:2,y:6}]}] };
const table={ type: "data_table", headers:["Site","Count"],rows:[["West",9],["North",3]]};
const insert={type:"data_table",figureNumber:"2",columns:table.headers,rows:table.rows};

it.each([
  "The diagram represents a line L with equation 2x + 3y = 12. Calculate its gradient.",
  "In the diagram, the length AB is 12 cm. Find the angle.",
  "Use the graph to estimate the total.",
  "The photograph shows a coast. Describe two features.",
  "Refer to the map. Explain the pattern.",
  "Use the passage to explain the author's view.",
  "Study the following table. Find the mean.",
  "Use the separate resource booklet to identify the likely cause.",
  "Le schéma représente un circuit. Calculer la tension.",
  "À partir du tableau, calculer la moyenne.",
  "D’après la figure 2, déterminer le maximum.",
  "En el gráfico, identifica la tendencia.",
  "Según la tabla, calcula la media.",
  "Utiliza el texto siguiente para justificar tu respuesta.",
])("flags a missing student-facing resource in %s", text=>{
  expect(referencesResource(text)).toBe(true);
  expect(check(text,{has_figures:true,diagram_config:{},figure_urls:[]})).toEqual(missing);
});
it.each([
  "Draw a diagram to illustrate your reasoning.",
  "Construct the graph of y = x + 3. Use the graph to estimate the solution.",
  "Use the graph you drew in part (a) to estimate the solution.",
  "A Venn diagram could be drawn. Find the probability.",
  "Describe the transformation of the graph of y = f(x).",
  "Give your answer to 2 significant figures.",
  "Find the current in the circuit when V = 6 V and R = 2 ohms.",
  "Tracer la courbe de la fonction.",
  "Dibuja el diagrama de fuerzas.",
  "What does this program output?\n\n```js\nconsole.log('Use Figure 2 and the diagram below.');\n```",
])("preserves construction, independent and program text in %s",text=>{
  expect(referencesResource(text)).toBe(false);
  expect(check(text)).toEqual([]);
});
it("keeps the existing graph dependency when drawing a new diagram",()=>{
  expect(check("Using the graph, draw a diagram to explain the trend.")).toEqual(missing);
  expect(check("Using the graph, draw a diagram to explain the trend.",{diagram_config:chart})).toEqual([]);
});
it("rejects a wrong resource kind or contradictory visible label",()=>{
  expect(check("Use the table to find the difference.",{diagram_config:chart})).toEqual(missing);
  expect(check("Use the bar chart to find the difference.",{diagram_config:chart})).toEqual(missing);
  expect(check("Use the diagram to find the difference.",{diagram_config:table})).toEqual(missing);
  expect(check("Use Table 2 to find the difference.",{diagram_config:{...table,caption:"Table 1"}})).toEqual(missing);
  expect(check("Use Table 2 to find the difference.",{diagram_config:{...table,caption:"Table 2"}})).toEqual([]);
  expect(check("Use Figures 1 and 2 to compare the trends.",{diagram_config:chart})).toEqual(missing);
  expect(check("Use the table to calculate the range.\n|Site|Count|\n|---|---|\n|West|9|\n|North|3|")).toEqual([]);
});
it("resolves nested public assets and retains categorical-map and comparison safeguards",()=>{
  const map={type:"map_points",figureNumber:"1",points:[{name:"West",category:"A"}]};
  expect(check("Use Figures 1 and 2 to describe the patterns.",{},[[map,insert]])).toEqual([]);
  expect(check("Use Figures 1 and 2 to describe the patterns.",{},[[map]])).toEqual(missing);
  expect(check("Use Figure 1 to calculate the difference.",{},[map])[0]?.detail).toContain("categorical map");
  expect(check("Use Figure 2 to calculate the difference between West and South.",{},[insert])[0]?.detail).toContain("comparison");
  expect(check("Use Figure 2 to calculate the difference between West and North.",{},[insert])).toEqual([]);
});
it("checks public passages, assigned tables and image labels without trusting empty resources",()=>{
  const item={source_label:"Source A",resource_type:"passage",content_text:"Public passage."};
  expect(check("Using Source A, assess the writer's argument.",{},[[],item])).toEqual([]);
  expect(check("Using Source B, assess the writer's argument.",{},[item])).toEqual(missing);
  expect(check("Using Source A, assess the writer's argument.",{},[{...item,content_text:""}])).toEqual(missing);
  expect(check("Use the image below to identify a feature.",{figure_urls:["https://example.test/feature.png"]})).toEqual([]);
  const investigation={...insert,displayLabel:"Booklet Investigation A",stimulusVersion:1,stimulusPartIds:["part-a"]};
  expect(check("Use the table in Booklet Investigation A to calculate the difference.",{},[investigation])).toEqual([]);
  expect(check("Use the table in Booklet Investigation B to calculate the difference.",{},[investigation])).toEqual(missing);
  expect(check("Use the table in Booklet Investigation A to calculate the difference.",{},[{...investigation,type:"text_extract",paragraphs:["No table here."]}])).toEqual(missing);
});
it("requires visible data for an interactive reading while leaving student plotting intact",()=>{
  const task="Use the graph to find the maximum.";
  const interpretation={graphType:"interpretation",interpretationFields:[{id:"max",type:"text",question:"Maximum"}],graphConfig:{series:chart.datasets}};
  expect(check(task,{question_type:"graph_interpretation",correct_answer:JSON.stringify(interpretation)})).toEqual([]);
  expect(check(task,{question_type:"graph_interpretation",diagram_config:{...interpretation,graphConfig:{series:[]}}})).toEqual(missing);
  expect(check(task,{question_type:"graph_interpretation",diagram_config:{...interpretation,interpretationFields:[]}})[0].detail).toContain("answer field");
  const plotting={graphType:"plotting",graphConfig:{series:[]},plottingAnswer:{expectedPoints:chart.datasets[0].data}};
  expect(check(task,{question_type:"graph_plotting",diagram_config:plotting})).toEqual(missing);
  expect(check("Plot the points on the graph provided.",{question_type:"graph_plotting",diagram_config:plotting})).toEqual([]);
  expect(check("Plot the graph of y = x + 2.",{question_type:"graph_plotting",diagram_config:plotting})).toEqual([]);
});
it("checks graph reading bounds and does not treat answer fields as drawing controls",()=>{
  const graphConfig={chartType:"line",series:chart.datasets,domainX:[0,1]};
  const wrapper={graphType:"interpretation",interpretationFields:[{id:"max",type:"text",question:"Maximum"}],graphConfig};
  const row={question_type:"graph_interpretation",diagram_config:wrapper};
  expect(check("Read the maximum from the graph.",row)[0]?.detail).toContain("clips");
  const valid={...row,diagram_config:{...wrapper,graphConfig:{...graphConfig,domainX:[0,3]}}};
  expect(check("Draw a straight line on the graph.",valid)[0]?.detail).toContain("drawing controls");
});
it("handles an explicitly embedded extract and a public practice response grid",()=>{
  expect(check('Source A: “The town experienced a decade of growth.”\nUse Source A to identify a local trend.')).toEqual([]);
  expect(check('Source A: “The town experienced a decade of growth.”\nUse Source B to identify a local trend.')).toEqual(missing);
  const responseGrid={headers:["x","y"], rows:[{label:"Row A"}]};
  expect(check("Complete the table.",{question_type:"table_grid",responseGrid})).toEqual([]);
  expect(check("Complete the table.",{question_type:"table_grid",correct_answer:JSON.stringify({table_data:responseGrid})})).toEqual(missing);
});
