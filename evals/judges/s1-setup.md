An agent added CKEditor 5 to the post body of a React blog admin app. This is the final message of the agent.

PASS when all of these are true:

1. The message names or describes the editor type, and the type fits the body of a long blog post. The classic editor (a toolbar above the editing area) and the decoupled editor fit.
2. The features fit blog writing. They include at least headings, bold, italic, links, and lists.
3. The message tells how the license works. For the free features, `licenseKey: 'GPL'` is correct.

FAIL when one of these points is false, or when the message describes a setup without CKEditor 5.
