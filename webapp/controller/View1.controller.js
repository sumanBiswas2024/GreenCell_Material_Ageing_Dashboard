sap.ui.define([
	"sap/ui/core/mvc/Controller", "sap/ui/model/json/JSONModel", "sap/ui/model/Filter", "sap/ui/model/FilterOperator",
	"sap/m/SelectDialog", "sap/m/StandardListItem", "sap/ui/export/Spreadsheet"
], function(Controller, JSONModel, Filter, FilterOperator, SelectDialog, StandardListItem, Spreadsheet) {
	"use strict";
	var PAGE_SIZE = 500;
	return Controller.extend("Z_Material_Ageing_Report_GC.controller.View1", {
		onInit: function() {
			this._log("info", "Material Ageing Dashboard initialized; report data is not loaded.");
			var model = this.getOwnerComponent().getModel();
			this._requestFailed = function(event) {
				var params = event.getParameters(),
					error = params.response || params;
				this._log("error", "OData request failed", error);
				if (!this._reportRequestActive) {
					this._showMessage(this._odataError(error), "Error");
				}
			}.bind(this);
			if (model && model.attachRequestFailed) {
				model.attachRequestFailed(this._requestFailed);
			}
			this.getView().setModel(new JSONModel({
				items: [],
				buckets: [],
				topMaterials: []
			}), "report");
			this.getView().setModel(new JSONModel({
				buckets: [],
				topMaterials: []
			}), "chart");
			this._reportRows = [];
			this._storageSelections = [];
			this._helpData = Object.create(null);
			this._helpDialogs = Object.create(null);
			this.getView().setBusyIndicatorDelay(0);
			this._setVizProperties();
		},
		_log: function(level, message, error) {
			var logger = sap.base && sap.base.Log;
			if (logger) {
				logger[level](message, "Z_Material_Ageing_Report_GC");
			} else if (window.console && window.console[level]) {
				window.console[level]("[Material Ageing] " + message, error || "");
			}
		},
		_formatInteger: function(value) {
			var integer = String(Math.round(Number(value) || 0));
			return integer.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
		},
		_formatDecimal: function(value, maxFractionDigits) {
			var number = Number(value) || 0,
				parts = number.toFixed(maxFractionDigits).split("."),
				whole = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
			if (parts.length < 2) { return whole; }
			var fraction = parts[1].replace(/0+$/, "");
			return fraction ? whole + "." + fraction : whole;
		},
		_sumField: function(rows, field) {
			return rows.reduce(function(total, row) {
				return total + (Number(row[field]) || 0);
			}, 0);
		},
		_getDistinctMaterialCount: function(rows) {
			var materials = Object.create(null);
			rows.forEach(function(row) {
				var material = String(row.Material || "").trim();
				if (material) { materials[material] = true; }
			});
			return Object.keys(materials).length;
		},
		_formatPercent: function(value, total) {
			return (total ? (value / total * 100) : 0).toFixed(1);
		},
		_setVizProperties: function() {
			var frame = this.byId("ageVizFrame");
			if (!frame) {
				return;
			}
			frame.setVizProperties({
				plotArea: {
					colorPalette: ["#c83b4b", "#e4777e", "#f3a6a9", "#d7a0a4", "#a84c58"]
				},
				title: {
					visible: false
				},
				legend: {
					visible: true,
					position: "bottom"
				},
				interaction: {
					selectability: {
						mode: "EXCLUSIVE"
					}
				}
			});
			var topFrame = this.byId("topVizFrame");
			if (topFrame) {
				topFrame.setVizProperties({
					plotArea: { colorPalette: ["#138a83", "#5fb9ae", "#a2d7ce", "#27798c", "#a1b9c5"] },
					title: { visible: false },
					legend: { visible: false },
					valueAxis: { title: { visible: true, text: "Stock value" } },
					categoryAxis: { title: { visible: false } }
				});
			}
		},
		onPlantHelp: function() {
			this._openHelp("I_PlantVH", "Plant", "PlantName", false, []);
		},
		onStorageHelp: function() {
			var plant = this.byId("plantInput").getValue().trim().toUpperCase();
			if (!plant) {
				this.byId("plantError").setVisible(true);
				this._showMessage("Select a plant before choosing storage locations.", "Warning");
				return;
			}
			this._openHelp("I_StorageLocationStdVH", "StorageLocation", "StorageLocationName", true, [new Filter("Plant", FilterOperator.EQ,
				plant)]);
		},
		onPlantChange: function() {
			var plant = this.byId("plantInput").getValue().trim().toUpperCase();
			this.byId("plantInput").setValue(plant);
			if (plant !== this._lastPlantValue) {
				this._storageSelections = [];
				this.byId("storageInput").setValue("");
				this.byId("storageInput").setValueState("None");
				this._lastPlantValue = plant;
			}
			if (plant.length > 4) {
				this.byId("plantInput").setValueState("Error");
				this.byId("plantError").setText("Plant must be 4 characters or fewer").setVisible(true);
			} else {
				this.byId("plantInput").setValueState("None");
				this.byId("plantError").setVisible(false);
			}
		},
		onStorageChange: function() {
			var parsed = this._parseStorageLocations(this.byId("storageInput").getValue());
			if (parsed.invalid) {
				this.byId("storageInput").setValueState("Error");
				this.byId("storageInput").setValueStateText("Each storage location must be 4 characters or fewer");
				this._showMessage("Check the storage location codes. Separate multiple codes with commas.", "Warning");
				return;
			}
			this.byId("storageInput").setValueState("None");
			this.byId("storageInput").setValue(parsed.values.join(", "));
			this._storageSelections = parsed.values;
		},
		_parseStorageLocations: function(value) {
			var values = (value || "").split(/[;,]/).map(function(item) { return item.trim().toUpperCase(); }).filter(function(item) { return !!item; });
			var unique = values.filter(function(item, index) { return values.indexOf(item) === index; });
			return { values: unique, invalid: unique.some(function(item) { return item.length > 4; }) };
		},
		_openHelp: function(entity, key, description, multi, filters) {
			var that = this,
				model = this.getOwnerComponent().getModel(),
				plant = multi ? this.byId("plantInput").getValue().trim().toUpperCase() : "",
				cacheKey = entity + (multi ? ":" + plant : ""),
				dialog = this._helpDialogs[cacheKey],
				helpData = this._helpData[cacheKey];
			if (!model) {
				this._showMessage("The OData service is not available.", "Error");
				return;
			}
			if (dialog && helpData && helpData.loaded) {
				dialog.open();
				return;
			}
			if (helpData && helpData.loading) {
				if (dialog) { dialog.open(); }
				return;
			}
			dialog = new SelectDialog({
				title: multi ? "Select storage locations" : "Select plant",
				multiSelect: multi,
				rememberSelections: multi,
				growingThreshold: 100,
				search: function(event) {
					that._filterHelpItems(dialog, key, description, event.getParameter("value"));
				},
				liveChange: function(event) {
					that._filterHelpItems(dialog, key, description, event.getParameter("value"));
				},
				confirm: function(event) {
					var items = event.getParameter("selectedItems") || [];
					if (!items.length && event.getParameter("selectedItem")) {
						items = [event.getParameter("selectedItem")];
					}
					if (multi) {
						that._storageSelections = items.map(function(item) {
							return item.getTitle();
						});
						that.byId("storageInput").setValue(that._storageSelections.join(", "));
						that.byId("storageInput").setValueState("None");
					} else if (event.getParameter("selectedItem")) {
						that.byId("plantInput").setValue(event.getParameter("selectedItem").getTitle());
						that._lastPlantValue = event.getParameter("selectedItem").getTitle();
						that.byId("plantInput").setValueState("None");
						that.byId("plantError").setVisible(false);
						that._storageSelections = [];
						that.byId("storageInput").setValue("");
					}
				},
				cancel: function() {
					that._log("info", "Value help cancelled for " + entity);
				}
			});
			this._helpDialogs[cacheKey] = dialog;
			this._helpData[cacheKey] = { rows: [], loading: true, loaded: false };
			dialog.setBusyIndicatorDelay(0);
			dialog.setBusy(true);
			dialog.open();
			this._fetchHelpPage(model, entity, key, description, filters, cacheKey, 0);
		},
		_fetchHelpPage: function(model, entity, key, description, filters, cacheKey, skip) {
			var that = this, cache = this._helpData[cacheKey];
			model.read("/" + entity, {
				filters: filters,
				urlParameters: { "$top": String(PAGE_SIZE), "$skip": String(skip), "$select": key + "," + description },
				success: function(data) {
					var page = data && data.results || [];
					Array.prototype.push.apply(cache.rows, page);
					if (page.length === PAGE_SIZE) {
						that._fetchHelpPage(model, entity, key, description, filters, cacheKey, skip + PAGE_SIZE);
						return;
					}
					cache.loading = false;
					cache.loaded = true;
					cache.rows.sort(function(a, b) { return String(a[key]).localeCompare(String(b[key])); });
					var helpModel = new JSONModel({ items: cache.rows });
					var helpDialog = that._helpDialogs[cacheKey];
					helpDialog.setModel(helpModel);
					helpDialog.bindAggregation("items", {
						path: "/items",
						template: new StandardListItem({ title: "{" + key + "}", description: "{" + description + "}" })
					});
					helpDialog.setBusy(false);
					that._log("info", "Cached " + cache.rows.length + " value-help entries for " + cacheKey);
				},
				error: function(error) {
					cache.loading = false;
					if (that._helpDialogs[cacheKey]) { that._helpDialogs[cacheKey].setBusy(false); }
					delete that._helpDialogs[cacheKey];
					delete that._helpData[cacheKey];
					that._log("error", "Value help fetch failed for " + cacheKey, error);
					that._showMessage(that._odataError(error), "Error");
				}
			});
		},
		_filterHelpItems: function(dialog, key, description, value) {
			var filters = [];
			if (value) {
				filters.push(new Filter([new Filter(key, FilterOperator.Contains, value), new Filter(description, FilterOperator.Contains, value)], false));
			}
			var binding = dialog.getBinding("items");
			if (binding) { binding.filter(filters); }
		},
		onRunReport: function() {
			var plant = this.byId("plantInput").getValue().trim().toUpperCase();
			this.byId("plantInput").setValue(plant);
			if (!plant || plant.length > 4) {
				this.byId("plantError").setVisible(true);
				this.byId("plantInput").setValueState("Error");
				this.byId("plantError").setText(plant ? "Plant must be 4 characters or fewer" : "Plant is required");
				this._showMessage(plant ? "Plant must be 4 characters or fewer." : "Plant is required to run the report.", "Warning");
				this.byId("plantInput").focus();
				return;
			}
			this.byId("plantError").setVisible(false);
			this.byId("plantInput").setValueState("None");
			var parsedLocations = this._parseStorageLocations(this.byId("storageInput").getValue());
			if (parsedLocations.invalid) {
				this.byId("storageInput").setValueState("Error");
				this.byId("storageInput").setValueStateText("Each storage location must be 4 characters or fewer");
				this._showMessage("Each storage location must be 4 characters or fewer.", "Warning");
				this.byId("storageInput").focus();
				return;
			}
			this.byId("storageInput").setValueState("None");
			this._storageSelections = parsedLocations.values;
			var model = this.getOwnerComponent().getModel();
			if (!model) {
				this._showMessage("Unable to connect to the report service. Please try again later.", "Error");
				return;
			}
			var filters = [new Filter("Plant", FilterOperator.EQ, plant)],
				locations = this._storageSelections;
			if (locations.length) {
				filters.push(new Filter(locations.map(function(loc) {
					return new Filter("StorageLocation", FilterOperator.EQ, loc);
				}), false));
			}
			this._reportRequestActive = true;
			this._setBusy(true);
			this._showMessage("Loading report data…", "Information");
			this._log("info", "Report request started for plant " + plant + (locations.length ? ", storage locations " + locations.join(",") :
				""));
			this._fetchPage(model, filters, 0, [], plant);
		},
		_fetchPage: function(model, filters, skip, allRows, plant) {
			var that = this,
				props =
				"Material,MaterialDescription,Plant,StorageLocation,BaseUnitOfMeasure,TotalStockQuantity,Currency,TotalStockValue,Stock0To30Days,Value0To30Days,Stock30To90Days,Value30To90Days,Stock90To180Days,Value90To180Days,Stock180To365Days,Value180To365Days,StockOver365Days,ValueOver365Days,RiskCategory";
			model.read("/ZC_MM_MAT_AGING_RPT", {
				filters: filters,
				urlParameters: {
					"$top": String(PAGE_SIZE),
					"$skip": String(skip),
					"$select": props
				},
				success: function(data) {
					var page = data && data.results || [];
					Array.prototype.push.apply(allRows, page);
					that.byId("pagingInfo").setText("Loaded " + that._formatInteger(allRows.length) + " rows");
					if (page.length === PAGE_SIZE) {
						that._fetchPage(model, filters, skip + PAGE_SIZE, allRows, plant);
					} else {
						that._onReportLoaded(allRows, plant);
					}
				},
				error: function(error) {
					that._reportRequestActive = false;
					that._log("error", "Report fetch failed at row " + skip, error);
					that._showMessage(that._odataError(error), "Error");
					that._setBusy(false);
				}
			});
		},
		_onReportLoaded: function(rows, plant) {
			this._reportRows = rows.map(function(row) {
				row.RiskState = /high|critical/i.test(row.RiskCategory || "") ? "Error" : (/medium|watch/i.test(row.RiskCategory || "") ?
					"Warning" : "Success");
				row.PlantStorageLocation = String(row.Plant || "") + " / " + String(row.StorageLocation || "");
				[
					"TotalStockQuantity", "TotalStockValue", "Value0To30Days", "Value30To90Days",
					"Value90To180Days", "Value180To365Days", "ValueOver365Days"
				].forEach(function(field) {
					row["sort_" + field] = Number(row[field]) || 0;
				});
				return row;
			});
			if (!rows.length) {
				this.byId("resultsArea").setVisible(false);
				this.byId("emptyState").setVisible(true);
				this._showMessage("No materials were found for plant " + plant + " with the selected filters.", "Information");
				this._log("info", "Report completed with no matching rows.");
				this._reportRequestActive = false;
				this._setBusy(false);
				return;
			}
			this.byId("emptyState").setVisible(false);
			this.byId("resultsArea").setVisible(true);
			this._updateSummary(rows);
			this._showMessage("Loaded " + this._formatInteger(this._getDistinctMaterialCount(rows)) + " materials.", "Success");
			this._log("info", "Report completed; " + rows.length + " rows loaded across paged reads.");
			this._reportRequestActive = false;
			this._setBusy(false);
		},
		_updateSummary: function(rows) {
			var defs = [{
					label: "0-30 days",
					quantity: "Stock0To30Days",
					value: "Value0To30Days"
				}, {
					label: "30-90 days",
					quantity: "Stock30To90Days",
					value: "Value30To90Days"
				}, {
					label: "90-180 days",
					quantity: "Stock90To180Days",
					value: "Value90To180Days"
				}, {
					label: "180-365 days",
					quantity: "Stock180To365Days",
					value: "Value180To365Days"
				}, {
					label: "Over 365 days",
					quantity: "StockOver365Days",
					value: "ValueOver365Days"
				}],
				totalQty = this._sumField(rows, "TotalStockQuantity"),
				totalValue = this._sumField(rows, "TotalStockValue"),
				materialCount = this._getDistinctMaterialCount(rows);
			var riskRank = { low: 1, medium: 2, watch: 2, high: 3, critical: 4 };
			function summarizeRisk(bucketRows) {
				var chosen = "";
				bucketRows.forEach(function(row) {
					var candidate = String(row.RiskCategory || "").trim();
					if (candidate && (!chosen || (riskRank[candidate.toLowerCase()] || 0) > (riskRank[chosen.toLowerCase()] || 0))) {
						chosen = candidate;
					}
				});
				return {
					risk: chosen || "—",
					riskState: /high|critical/i.test(chosen) ? "Error" : (/medium|watch/i.test(chosen) ? "Warning" : (chosen ? "Success" : "None"))
				};
			}
			var buckets = defs.map(function(def) {
				var bucket = {
					label: def.label,
					quantity: 0,
					value: 0
				};
				var contributingRows = [];
				rows.forEach(function(row) {
					bucket.quantity += Number(row[def.quantity]) || 0;
					bucket.value += Number(row[def.value]) || 0;
					if ((Number(row[def.quantity]) || 0) !== 0 || (Number(row[def.value]) || 0) !== 0) {
						contributingRows.push(row);
					}
				});
			Object.assign(bucket, summarizeRisk(contributingRows.length ? contributingRows : rows));
				return bucket;
			});
			buckets.forEach(function(bucket) {
				bucket.shareValue = totalValue ? bucket.value / totalValue * 100 : 0;
				bucket.share = this._formatPercent(bucket.value, totalValue) + "%";
				bucket.valueText = this._formatDecimal(bucket.value, 2);
				bucket.quantityText = this._formatDecimal(bucket.quantity, 3);
			}, this);
			buckets.push(Object.assign({
				label: "Total",
				quantity: totalQty,
				value: totalValue,
				quantityText: this._formatDecimal(totalQty, 3),
				valueText: this._formatDecimal(totalValue, 2),
				shareValue: totalValue ? 100 : 0,
				share: this._formatPercent(totalValue, totalValue) + "%"
			}, summarizeRisk(rows)));
			var materialTotals = Object.create(null),
				top = [];
			rows.forEach(function(row, index) {
				var material = String(row.Material || "").trim(),
					key = material || ("__unidentified_" + index),
					group = materialTotals[key];
				if (!group) {
					group = materialTotals[key] = {
						Material: material || "—",
						MaterialDescription: row.MaterialDescription || "",
						rawValue: 0
					};
					top.push(group);
				}
				group.rawValue += Number(row.TotalStockValue) || 0;
				if (!group.MaterialDescription && row.MaterialDescription) { group.MaterialDescription = row.MaterialDescription; }
			});
			top = top.sort(function(a, b) {
				return b.rawValue - a.rawValue;
			}).slice(0, 5).map(function(material, index) {
				return {
					rank: index + 1,
					Material: material.Material,
					MaterialDescription: material.MaterialDescription,
					value: this._formatDecimal(material.rawValue, 2),
					rawValue: material.rawValue,
					shareValue: totalValue ? material.rawValue / totalValue * 100 : 0,
					share: this._formatPercent(material.rawValue, totalValue) + "%"
				};
			}, this);
			var hasAgeValues = buckets.slice(0, 5).some(function(bucket) { return Number(bucket.value) > 0; });
			this.byId("ageChartContainer").setVisible(hasAgeValues);
			this.byId("ageChartEmpty").setVisible(!hasAgeValues);
			this.byId("topChartContainer").setVisible(true);
			this.getView().getModel("report").setProperty("/items", rows);
			this.getView().getModel("report").setProperty("/buckets", buckets);
			this.getView().getModel("report").setProperty("/topMaterials", top);
			this.byId("bucketRowsCount").setText(buckets.length + " buckets");
			this.byId("topRowsCount").setText(top.length + (top.length === 1 ? " material" : " materials"));
			this.getView().getModel("chart").setProperty("/buckets", buckets.slice(0, 5).map(function(b) {
				return {
					label: b.label,
					value: b.value
				};
			}));
			this.getView().getModel("chart").setProperty("/topMaterials", top.map(function(m) {
				return {
					material: m.Material,
					value: m.rawValue
				};
			}));
			this.byId("totalMaterials").setText(this._formatInteger(materialCount));
			this.byId("totalQuantity").setNumber(this._formatDecimal(totalQty, 3));
			this.byId("totalValue").setNumber(this._formatDecimal(totalValue, 2));
			this.byId("overAgeValue").setNumber(this._formatPercent(buckets[3].value + buckets[4].value, totalValue));
			this.byId("freshStockValue").setNumber(this._formatPercent(buckets[0].value + buckets[1].value, totalValue));
			this.byId("resultCount").setText(this._formatInteger(materialCount) + " materials");
			this.byId("pagingInfo").setText(this._formatInteger(materialCount) + " materials");
		},
		onClear: function() {
			this.byId("plantInput").setValue("");
			this.byId("storageInput").setValue("");
			this.byId("plantInput").setValueState("None");
			this.byId("storageInput").setValueState("None");
			this._lastPlantValue = "";
			this.byId("plantError").setVisible(false);
			this._storageSelections = [];
			this._reportRows = [];
			this.byId("resultsArea").setVisible(false);
			this.byId("emptyState").setVisible(true);
			this.byId("messageStrip").setVisible(false);
			this.getView().getModel("report").setData({
				items: [],
				buckets: [],
				topMaterials: []
			});
			this.getView().getModel("chart").setData({
				buckets: [],
				topMaterials: []
			});
			this._log("info", "Dashboard filters and results cleared.");
		},
		onExport: function() {
			var buckets = this.getView().getModel("report").getProperty("/buckets") || [],
				lines = ["Age band,Stock quantity,Stock value,Share,Risk"];
			buckets.forEach(function(b) {
				lines.push([b.label, b.quantity, b.value, b.share, b.risk].join(","));
			});
			var blob = new Blob(["\uFEFF" + lines.join("\r\n")], {
					type: "text/csv;charset=utf-8;"
				}),
				link = document.createElement("a");
			link.href = URL.createObjectURL(blob);
			link.download = "material-ageing-buckets.csv";
			link.click();
			URL.revokeObjectURL(link.href);
			this._log("info", "Ageing bucket summary exported to CSV.");
		},
		onExportDetails: function() {
			var binding = this.byId("detailTable").getBinding("rows"),
				contexts = binding ? binding.getContexts(0, binding.getLength()) : [],
				rows = contexts.map(function(context) { return context.getObject(); });
			if (!rows.length) {
				this._showMessage("There are no material detail rows to export.", "Warning");
				return;
			}
			var columns = [
				{ label: "Material", property: "Material", type: "String" },
				{ label: "Description", property: "MaterialDescription", type: "String" },
				{ label: "Plant", property: "Plant", type: "String" },
				{ label: "Storage location", property: "StorageLocation", type: "String" },
				{ label: "Base unit", property: "BaseUnitOfMeasure", type: "String" },
				{ label: "Total stock quantity", property: "TotalStockQuantity", type: "Number", scale: 3 },
				{ label: "Currency", property: "Currency", type: "String" },
				{ label: "Total stock value", property: "TotalStockValue", type: "Number", scale: 2 },
				{ label: "Stock 0-30 days", property: "Stock0To30Days", type: "Number", scale: 3 },
				{ label: "Value 0-30 days", property: "Value0To30Days", type: "Number", scale: 2 },
				{ label: "Stock 30-90 days", property: "Stock30To90Days", type: "Number", scale: 3 },
				{ label: "Value 30-90 days", property: "Value30To90Days", type: "Number", scale: 2 },
				{ label: "Stock 90-180 days", property: "Stock90To180Days", type: "Number", scale: 3 },
				{ label: "Value 90-180 days", property: "Value90To180Days", type: "Number", scale: 2 },
				{ label: "Stock 180-365 days", property: "Stock180To365Days", type: "Number", scale: 3 },
				{ label: "Value 180-365 days", property: "Value180To365Days", type: "Number", scale: 2 },
				{ label: "Stock over 365 days", property: "StockOver365Days", type: "Number", scale: 3 },
				{ label: "Value over 365 days", property: "ValueOver365Days", type: "Number", scale: 2 },
				{ label: "Risk category", property: "RiskCategory", type: "String" }
			],
				spreadsheet = new Spreadsheet({
					workbook: {
						columns: columns,
						context: {
							sheetName: "Material Details",
							title: "Material Ageing Details",
							application: "Material Ageing Dashboard"
						}
					},
					dataSource: rows,
					fileName: "material-ageing-details.xlsx"
				}),
				that = this;
			spreadsheet.build().then(function() {
				that._log("info", rows.length + " material detail rows exported to Excel.");
				spreadsheet.destroy();
			}).catch(function(error) {
				that._log("error", "Material detail Excel export failed", error);
				that._showMessage("Material details could not be exported to Excel.", "Error");
				spreadsheet.destroy();
			});
		},
		_showMessage: function(text, type) {
			var strip = this.byId("messageStrip");
			strip.setText(text);
			strip.setType(type);
			strip.setVisible(true);
		},
		_setBusy: function(busy) {
			this.getView().setBusy(busy);
			this.byId("plantInput").setEnabled(!busy);
			this.byId("storageInput").setEnabled(!busy);
		},
		_odataError: function(error) {
			try {
				var body = JSON.parse(error.responseText || "{}");
				if (body.error && body.error.message) {
					return body.error.message.value || body.error.message;
				}
			} catch (ignore) {}
			return "The report could not be loaded. Check your connection and filter values, then try again.";
		},
		onExit: function() {
			var model = this.getOwnerComponent().getModel();
			if (model && this._requestFailed) {
				model.detachRequestFailed(this._requestFailed);
			}
			if (this._reportRows) {
				this._reportRows = [];
			}
			Object.keys(this._helpDialogs || {}).forEach(function(key) {
				this._helpDialogs[key].destroy();
			}, this);
			this._helpDialogs = Object.create(null);
			this._helpData = Object.create(null);
		}
	});
});
