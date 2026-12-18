export function medians(report) {
    return [0, 5, 40].map(photos => {
        const samples = report.samples.filter(sample => sample.photos === photos);
        const median = key => samples.map(sample => sample[key]).sort((a, b) => a - b)[2];
        return { photos, open: median('openMs'), input: median('inputHandlerMs'),
            write: median('recordWriteMs'), saved: median('inputToSavedMs') };
    });
}
