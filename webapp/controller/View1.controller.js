sap.ui.define([
	"sap/ui/core/mvc/Controller", "sap/ui/model/json/JSONModel", "sap/ui/model/Filter", "sap/ui/model/FilterOperator",
	"sap/m/SelectDialog", "sap/m/StandardListItem", "sap/ui/model/Sorter"
], function(Controller, JSONModel, Filter, FilterOperator, SelectDialog, StandardListItem, Sorter) {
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
				model = this.getOwnerComponent().getModel();
			if (!model) {
				this._showMessage("The OData service is not available.", "Error");
				return;
			}
			var dialog = new SelectDialog({
				title: multi ? "Select storage locations" : "Select plant",
				multiSelect: multi,
				rememberSelections: multi,
				growingThreshold: 100,
				search: function(event) {
					var value = event.getParameter("value"),
						searchFilters = filters.slice();
					if (value) {
						searchFilters.push(new Filter([new Filter(key, FilterOperator.Contains, value), new Filter(description, FilterOperator.Contains,
							value)], false));
					}
					dialog.bindAggregation("items", {
						path: "/" + entity,
						parameters: {
							select: key + "," + description
						},
						filters: searchFilters,
						sorter: [new Sorter(key)],
						template: new StandardListItem({
							title: "{" + key + "}",
							description: "{" + description + "}",
							type: "Active"
						})
					});
				},
				liveChange: function(event) {
					var value = event.getParameter("value"),
						searchFilters = filters.slice();
					if (value) {
						searchFilters.push(new Filter([new Filter(key, FilterOperator.Contains, value), new Filter(description, FilterOperator.Contains,
							value)], false));
					}
					dialog.bindAggregation("items", {
						path: "/" + entity,
						parameters: {
							select: key + "," + description,
							top: 100
						},
						filters: searchFilters,
						sorter: [new Sorter(key)],
						template: new StandardListItem({
							title: "{" + key + "}",
							description: "{" + description + "}"
						})
					});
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
			dialog.setModel(model);
			dialog.bindAggregation("items", {
				path: "/" + entity,
				parameters: {
					select: key + "," + description,
					top: 100
				},
				filters: filters,
				sorter: [new Sorter(key)],
				template: new StandardListItem({
					title: "{" + key + "}",
					description: "{" + description + "}"
				})
			});
			dialog.setBusyIndicatorDelay(0);
			dialog.open();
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
					that._setBusy(false);
					that._log("error", "Report fetch failed at row " + skip, error);
					that._showMessage(that._odataError(error), "Error");
				}
			});
		},
		_onReportLoaded: function(rows, plant) {
			this._reportRequestActive = false;
			this._setBusy(false);
			this._reportRows = rows.map(function(row) {
				row.RiskState = /high|critical/i.test(row.RiskCategory || "") ? "Error" : (/medium|watch/i.test(row.RiskCategory || "") ?
					"Warning" : "Success");
				return row;
			});
			if (!rows.length) {
				this.byId("resultsArea").setVisible(false);
				this.byId("emptyState").setVisible(true);
				this._showMessage("No materials were found for plant " + plant + " with the selected filters.", "Information");
				this._log("info", "Report completed with no matching rows.");
				return;
			}
			this.byId("emptyState").setVisible(false);
			this.byId("resultsArea").setVisible(true);
			this._updateSummary(rows);
			this._showMessage("Loaded " + this._formatInteger(rows.length) + " materials.", "Success");
			this._log("info", "Report completed; " + rows.length + " rows loaded across paged reads.");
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
				}],
				totalQty = 0,
				totalValue = 0,
				oldValue = 0;
			var buckets = defs.map(function(def) {
				var bucket = {
					label: def.label,
					quantity: 0,
					value: 0
				};
				rows.forEach(function(row) {
					bucket.quantity += Number(row[def.quantity]) || 0;
					bucket.value += Number(row[def.value]) || 0;
				});
				return bucket;
			});
			rows.forEach(function(row) {
				totalQty += Number(row.TotalStockQuantity) || 0;
				totalValue += Number(row.TotalStockValue) || 0;
			});
			var knownQty = buckets.reduce(function(sum, b) {
					return sum + b.quantity;
				}, 0),
				knownValue = buckets.reduce(function(sum, b) {
					return sum + b.value;
				}, 0);
			var derivedQty = totalQty - knownQty,
				derivedValue = totalValue - knownValue;
			rows.forEach(function(row) {
				row.DerivedOver365Quantity = (Number(row.TotalStockQuantity) || 0) - (Number(row.Stock0To30Days) || 0) - (Number(row.Stock30To90Days) ||
					0) - (Number(row.Stock90To180Days) || 0) - (Number(row.Stock180To365Days) || 0);
				row.DerivedOver365Value = (Number(row.TotalStockValue) || 0) - (Number(row.Value0To30Days) || 0) - (Number(row.Value30To90Days) ||
					0) - (Number(row.Value90To180Days) || 0) - (Number(row.Value180To365Days) || 0);
			});
			buckets.push({
				label: "Over 365 days*",
				quantity: derivedQty,
				value: derivedValue
			});
			oldValue = buckets[4].value;
			buckets.forEach(function(bucket) {
				bucket.share = totalValue ? (bucket.value / totalValue * 100).toFixed(1) + "%" : "0.0%";
			});
			buckets.push({
				label: "Total",
				quantity: totalQty,
				value: totalValue,
				share: totalValue ? "100.0%" : "0.0%"
			});
			var top = rows.slice().sort(function(a, b) {
					return (Number(b.TotalStockValue) || 0) - (Number(a.TotalStockValue) || 0);
				}).slice(0, 5),
				running = 0,
				that = this;
			top = top.map(function(row, index) {
				var value = Number(row.TotalStockValue) || 0,
					share = totalValue ? value / totalValue * 100 : 0;
				running += share;
				return {
					rank: index + 1,
					Material: row.Material,
					MaterialDescription: row.MaterialDescription,
					value: that._formatDecimal(value, 2),
					rawValue: value,
					share: share.toFixed(1) + "%",
					cumulative: running.toFixed(1) + "%"
				};
			});
			var hasAgeValues = buckets.slice(0, 5).some(function(bucket) { return Number(bucket.value) > 0; });
			var hasTopValues = top.some(function(material) { return material.rawValue > 0; });
			this.byId("ageChartContainer").setVisible(hasAgeValues);
			this.byId("ageChartEmpty").setVisible(!hasAgeValues);
			this.byId("topChartContainer").setVisible(hasTopValues);
			this.byId("topChartEmpty").setVisible(!hasTopValues);
			this.getView().getModel("report").setProperty("/items", rows);
			this.getView().getModel("report").setProperty("/buckets", buckets);
			this.getView().getModel("report").setProperty("/topMaterials", top);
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
			this.byId("totalMaterials").setText(this._formatInteger(rows.length));
			this.byId("totalQuantity").setNumber(this._formatDecimal(totalQty, 3));
			this.byId("totalValue").setNumber(this._formatDecimal(totalValue, 2));
			this.byId("overAgeValue").setNumber(this._formatDecimal(buckets[3].value + derivedValue, 2));
			this.byId("resultCount").setText(this._formatInteger(rows.length) + " materials");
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
				lines = ["Age band,Stock quantity,Stock value,Share"];
			buckets.forEach(function(b) {
				lines.push([b.label, b.quantity, b.value, b.share].join(","));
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
		}
	});
});
