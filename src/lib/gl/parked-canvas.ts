/** How a canvas parked in <body> is styled to hold its GL context without
 * affecting the page: `position:fixed` with an explicit 1px box, not `absolute`. */
export const PARKED_CANVAS_STYLE =
	"position:fixed;top:0;left:0;width:1px;height:1px;visibility:hidden;pointer-events:none";
