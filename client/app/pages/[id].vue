<script setup lang="ts">
definePageMeta({
  path: `/:id(${videoIdPattern})`,
  alias: [`/shorts/:id(${videoIdPattern})`, `/live/:id(${videoIdPattern})`],
  redirect: to => ({ path: '/watch', query: { ...to.query, v: to.params.id } })
});
</script>
