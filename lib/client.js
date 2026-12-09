window.__ModuleLoader__.load({
	id: "@transo/transo-plugin-template",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let react_jsx_runtime = require("react/jsx-runtime");
		// src/shared/constants.ts
		/**
		* Replace these identifiers when scaffolding a new Transo plugin from this template.
		*/
		const PLUGIN_ID = "transo-plugin-template";
		const PACKAGE_ID = "@transo/transo-plugin-template";
		// src/client/Panel.tsx
		function Panel({ sessionId }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				style: {
					padding: 16,
					fontSize: 13,
					lineHeight: 1.5
				},
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					style: {
						fontWeight: 600,
						marginBottom: 8
					},
					children: "Transo Plugin Template"
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					style: { opacity: .75 },
					children: ["Replace this panel with your plugin UI.", sessionId ? ` Session: ${sessionId}` : ""]
				})]
			});
		}
		// src/client/index.ts
		const name = `${PLUGIN_ID}-client`;
		const inject = ["slots", "sidebarRightTabs"];
		/**
		* Browser Cordis entry point compiled to `lib/client.js`.
		*/
		function apply(ctx) {
			ctx.effect(() => ctx.sidebarRightTabs.register({
				id: PACKAGE_ID,
				kind: PLUGIN_ID,
				priority: "extension",
				title: () => "Template",
				keepMounted: true
			}), `${PLUGIN_ID}: sidebar tab`);
			ctx.effect(() => ctx.slots.inject("sidebar.right.pane.tab", () => ctx.slots.register({
				name: "sidebar.right.pane.tab",
				key: PACKAGE_ID,
				inject: (sessionId) => ({ sessionId })
			}, Panel)), `${PLUGIN_ID}: sidebar panel`);
		}
		exports.apply = apply;
		exports.inject = inject;
		exports.name = name;
		return module.exports;
	}
});
