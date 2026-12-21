import { registerRootComponent } from 'expo';
import { File, Paths } from 'expo-file-system';
import { useEffect } from 'react';
import { sampleProductCutout } from './src/sample-product-files';
import { buildSpec } from './src/product-templates';
import { renderProductVideo } from './src/product';

async function run() {
  const results = new File(Paths.document, 'results.tsv');
  const rows: string[] = [];
  for (const [id, template] of [
    ['canta','campaign'], ['ayakkabi','discount'], ['krem','showcase'],
    ['canta','unboxing'], ['ayakkabi','editorial'], ['krem','lightTour'],
  ] as const) {
    const {uri, width, height} = await sampleProductCutout(id);
    for (const ratio of ['9:16','4:5','1:1'] as const) {
      const name = id + '-' + template + '-' + ratio.replace(':','x');
      const spec = buildSpec({ template, ratio, product: uri, productSize: {width,height},
        quality:'1080p', watermark:false, music:null, palette:'noir',
        headline:'', price:'', badge:'', cta:'' });
      const clip = await renderProductVideo(spec, name, () => {});
      rows.push([name, clip.file, spec.fps * spec.duration].join('\t'));
      results.write(rows.join('\n') + '\n');
    }
  }
}
registerRootComponent(function SampleTest() {
  useEffect(() => {
    run().catch(e => new File(Paths.document,'failed.txt').write(String(e)));
  }, []);
  return null;
});
