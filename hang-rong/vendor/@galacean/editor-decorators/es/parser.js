const supportedTypes = [
    "Input",
    "Boolean",
    "Slider",
    "Number",
    "Vector2",
    "Vector3",
    "Vector4",
    "Rect",
    "Color",
    "Select",
    "AssetPicker",
    "Textarea",
];
function parser(input) {
    input = input
        // Remove all comments
        .replace(/\/\/.*$/gm, "")
        // Remove the last comma from the object
        .replace(/,\s*}/gm, "}");
    const regex = /@inspect\(['"](\w+)['"],?\s?(\{[\s\S]*?\})?\)\s*(?:public|private|static)?\s*(\w+)[:\s\w]+?\s*=\s*['"]?(\w+)['"]?;?/g;
    const properties = [];
    let matches;
    while ((matches = regex.exec(input)) !== null) {
        // eslint-disable-next-line prefer-const
        let [, propertyType, propertyOptions, propertyName, propertyValue] = matches;
        if (supportedTypes.indexOf(propertyType) === -1) {
            console.warn(`Unsupported property type: ${propertyType}`);
            continue;
        }
        let options = {
            property: propertyName.toString(),
            label: propertyName.toString(),
            type: propertyType,
        };
        if (propertyOptions) {
            propertyOptions = propertyOptions
                .trim()
                .replace(/\s+/g, " ")
                .replace(/'/g, '"')
                .replace(/(\w+):/g, '"$1":');
            try {
                options = JSON.parse(propertyOptions);
                // @ts-ignore
                options.type = propertyType;
                options.label = options.label || propertyName;
                options.property = options.label || propertyName;
            }
            catch (error) {
                console.warn(`Failed to parse property options: ${propertyOptions}`);
            }
        }
        // Convert property value based on its type
        if (["Number", "Slider"].includes(propertyType)) {
            // @ts-ignore
            propertyValue = parseFloat(propertyValue);
        }
        properties.push({
            // @ts-ignore
            propertyType,
            propertyOptions: options,
            propertyName,
            propertyValue,
        });
    }
    return properties;
}

export { parser };
