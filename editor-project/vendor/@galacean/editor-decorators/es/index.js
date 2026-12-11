const __inspectProperties__ = "__inspectProperties__";
const __viewportCamera__ = "__viewportCamera__";

function hasProp(target, prop) {
    return Object.prototype.hasOwnProperty.call(target, prop);
}
function addHiddenProp(target, propName, value) {
    Object.defineProperty(target, propName, {
        enumerable: false,
        writable: true,
        configurable: true,
        value,
    });
}
/**
 * Add a property to the script which can be inspected in the Inspector panel.
 * @param type the property type
 * @param options define the options of the property
 * @returns
 */
function inspect(type, options) {
    return function (targetOrValue, context) {
        if (context && context.addInitializer) {
            // stage-3 decorator proposal
            context.addInitializer(function () {
                this.__inspectProperties__ = this.__inspectProperties__ || [];
                this.__inspectProperties__.push(Object.assign(Object.assign({}, options), { type, property: context.name.toString(), label: options && options.label ? options.label : context.name.toString() }));
            });
        }
        else {
            const target = targetOrValue ? targetOrValue : this;
            // downgraded to legacy decorator proposal
            if (!hasProp(target, __inspectProperties__)) {
                addHiddenProp(target, __inspectProperties__, []);
            }
            target[__inspectProperties__].push(Object.assign(Object.assign({}, options), { type, property: context.toString(), label: options && options.label ? options.label : context.toString() }));
        }
    };
}
/**
 *
 * @returns
 */
function viewportCamera() {
    return function (target) {
        target.prototype[__viewportCamera__] = true;
    };
}

export { __inspectProperties__, __viewportCamera__, inspect, viewportCamera };
